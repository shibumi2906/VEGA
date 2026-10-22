"""Deterministic bounded master assembly, no caller-supplied FFmpeg options."""
import base64
import hashlib
import json
import pathlib
import tempfile
from . import run, probe, LIMIT


def render(request):
    if set(request) != {'operation', 'document'}:
        raise ValueError('MEDIA_PROTOCOL_INVALID')
    document = request['document']
    content = document['content']
    timeline = content['timeline']
    tracks = timeline['tracks']
    if not isinstance(tracks, list) or len(tracks) > 12:
        raise ValueError('MEDIA_TRACK_LIMIT')
    for track in tracks:
        if track['kind'] not in ['shots', 'dialogue', 'music', 'fx', 'temp-voice'] or type(track['muted']) is not bool or type(track['volume']) not in [int, float] or not 0 <= track['volume'] <= 2 or len(track['clips']) > 200:
            raise ValueError('MEDIA_TRACK_INVALID')
        for clip in track['clips']:
            if any(type(clip[key]) is not int or not 0 <= clip[key] <= 216000 for key in ['startFrame', 'trimFrame', 'durationFrames']):
                raise ValueError('MEDIA_CLIP_INVALID')
    if document['kind'] != 'media' or content['profile'] != 'h264-aac-720p-v1':
        raise ValueError('MEDIA_PROFILE_UNSUPPORTED')
    fps = timeline['fps']
    if type(fps['numerator']) is not int or type(fps['denominator']) is not int or type(timeline['durationFrames']) is not int:
        raise ValueError('MEDIA_TIME_INVALID')
    rate = f'{fps["numerator"]}/{fps["denominator"]}'
    if rate not in ['24/1', '25/1', '30/1', '30000/1001']:
        raise ValueError('MEDIA_FPS_UNSUPPORTED')
    seconds = lambda frames: frames * fps['denominator'] / fps['numerator']
    duration = seconds(timeline['durationFrames'])
    if not 0 < duration <= 120:
        raise ValueError('MEDIA_DURATION_UNSUPPORTED')
    shots = [t for t in timeline['tracks'] if t['kind'] == 'shots' and not t['muted']]
    if len(shots) != 1:
        raise ValueError('MEDIA_SHOTS_REQUIRED')
    ordered = sorted(shots[0]['clips'], key=lambda c: c['startFrame'])
    at = 0
    for clip in ordered:
        if clip['startFrame'] != at or clip['durationFrames'] <= 0:
            raise ValueError('MEDIA_EMPTY_FRAMES')
        at += clip['durationFrames']
    if at != timeline['durationFrames']:
        raise ValueError('MEDIA_EMPTY_FRAMES')
    with tempfile.TemporaryDirectory(prefix='vega-render-') as directory:
        root = pathlib.Path(directory)
        resources = {}
        for number, resource in enumerate(document['resources']):
            data = base64.b64decode(resource['bytes'], validate=True)
            if len(data) > LIMIT or hashlib.sha256(data).hexdigest() != resource['hash']:
                raise ValueError('MEDIA_RESOURCE_HASH')
            ext = {'video/mp4': '.mp4', 'audio/wav': '.wav', 'image/png': '.png'}[resource['mime']]
            path = root / f'asset{number}{ext}'
            path.write_bytes(data)
            resources[resource['versionId']] = (path, resource['mime'])
        inputs = []
        filters = []
        index = 0
        for clip in ordered:
            version = clip['imageVersionId'] or content['sourceVersions'][clip['sourceId']]
            path, mime = resources[version]
            if mime == 'image/png':
                inputs += ['-loop', '1', '-framerate', rate, '-t', str(seconds(clip['durationFrames']))]
            else:
                probe(path)
            inputs += ['-protocol_whitelist', 'file,pipe', '-i', str(path)]
            filters.append(f'[{index}:v]trim=start={seconds(clip["trimFrame"])}:duration={seconds(clip["durationFrames"])},setpts=PTS-STARTPTS,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={rate},format=yuv420p[v{index}]')
            index += 1
        filters.append(''.join(f'[v{i}]' for i in range(index)) + f'concat=n={index}:v=1:a=0[vout]')
        inputs += ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
        filters.append(f'[{index}:a]atrim=duration={duration},asetpts=PTS-STARTPTS[base]')
        index += 1
        audio = ['[base]']
        for track in timeline['tracks']:
            if track['kind'] == 'shots' or track['muted']:
                continue
            for clip in track['clips']:
                path, mime = resources[content['sourceVersions'][clip['sourceId']]]
                if mime != 'audio/wav':
                    raise ValueError('MEDIA_AUDIO_SOURCE_REQUIRED')
                inputs += ['-protocol_whitelist', 'file,pipe', '-i', str(path)]
                delay = round(seconds(clip['startFrame']) * 1000)
                filters.append(f'[{index}:a]atrim=start={seconds(clip["trimFrame"])}:duration={seconds(clip["durationFrames"])},asetpts=PTS-STARTPTS,aresample=48000,volume={track["volume"]},adelay={delay}:all=1[a{index}]')
                audio.append(f'[a{index}]')
                index += 1
        filters.append(''.join(audio) + f'amix=inputs={len(audio)}:normalize=0:duration=longest,alimiter=limit=0.95:latency=1[aout]')
        output = root / 'animatic.mp4'
        run(['ffmpeg', '-v', 'error', '-nostdin', '-threads', '1', '-filter_complex_threads', '1', *inputs, '-filter_complex', ';'.join(filters), '-map', '[vout]', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-threads', '1', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-r', rate, '-t', str(duration), '-map_metadata', '-1', '-map_chapters', '-1', '-movflags', '+faststart', '-y', str(output)])
        metadata = probe(output)
        if abs(metadata['durationSeconds'] - duration) > seconds(1) + 0.001:
            raise ValueError('MEDIA_RENDER_DURATION_MISMATCH')
        result = output.read_bytes()
        if len(result) > LIMIT:
            raise ValueError('MEDIA_OUTPUT_SIZE_LIMIT')
        return {'bytes': base64.b64encode(result).decode('ascii'), 'metadata': metadata, 'toolchain': run(['ffmpeg', '-version']).decode().splitlines()[0]}
