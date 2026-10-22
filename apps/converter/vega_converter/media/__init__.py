"""Bounded file-only FFmpeg/ffprobe operations. The caller supplies no commands."""
import base64
import json
import pathlib
import subprocess
import tempfile

LIMIT = 16 * 1024 * 1024


def run(args):
    try:
        return subprocess.run(args, check=True, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE, timeout=30).stdout
    except (subprocess.SubprocessError, OSError) as error:
        raise ValueError('MEDIA_TOOL_FAILED') from error


def probe(path):
    result = json.loads(run(['ffprobe', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_streams', '-show_format', '-of', 'json', str(path)]))
    streams = result.get('streams', [])
    if not streams or len(streams) > 2:
        raise ValueError('MEDIA_STREAMS_UNSUPPORTED')
    for stream in streams:
        kind = stream.get('codec_type')
        if kind == 'video':
            if stream.get('codec_name') != 'h264' or stream.get('width', 0) > 3840 or stream.get('height', 0) > 2160:
                raise ValueError('MEDIA_VIDEO_CODEC_UNSUPPORTED')
            if stream.get('avg_frame_rate') not in ['24/1', '25/1', '30/1', '30000/1001']:
                raise ValueError('MEDIA_FRAME_RATE_UNSUPPORTED')
        elif kind == 'audio':
            if stream.get('codec_name') not in ['pcm_s16le', 'aac'] or int(stream.get('sample_rate', 0)) not in [44100, 48000] or stream.get('channels', 0) > 2:
                raise ValueError('MEDIA_AUDIO_CODEC_UNSUPPORTED')
        else:
            raise ValueError('MEDIA_STREAM_UNSUPPORTED')
    duration = float(result['format'].get('duration', 0))
    if not 0 < duration <= 120:
        raise ValueError('MEDIA_DURATION_UNSUPPORTED')
    return {'durationSeconds': duration, 'streams': [{k: s[k] for k in ['codec_type', 'codec_name', 'width', 'height', 'avg_frame_rate', 'sample_rate', 'channels'] if k in s} for s in streams]}


def transcode(request):
    if set(request) != {'operation', 'bytes', 'mime'} or request['mime'] not in ['video/mp4', 'audio/wav']:
        raise ValueError('MEDIA_PROTOCOL_INVALID')
    data = base64.b64decode(request['bytes'], validate=True)
    if not data or len(data) > LIMIT:
        raise ValueError('MEDIA_SIZE_LIMIT')
    with tempfile.TemporaryDirectory(prefix='vega-media-') as directory:
        path = pathlib.Path(directory) / ('master.mp4' if request['mime'] == 'video/mp4' else 'master.wav')
        path.write_bytes(data)
        metadata = probe(path)
        video = any(s['codec_type'] == 'video' for s in metadata['streams'])
        if video != (request['mime'] == 'video/mp4'):
            raise ValueError('MEDIA_MIME_MISMATCH')
        output = pathlib.Path(directory) / ('proxy.mp4' if video else 'proxy.wav')
        options = ['-vf', 'scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac'] if video else ['-vn', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '1']
        run(['ffmpeg', '-v', 'error', '-nostdin', '-threads', '1', '-protocol_whitelist', 'file,pipe', '-i', str(path), *options, '-map_metadata', '-1', '-y', str(output)])
        proxy = output.read_bytes()
        if not proxy or len(proxy) > LIMIT:
            raise ValueError('MEDIA_PROXY_SIZE_LIMIT')
        return {'metadata': metadata, 'proxy': base64.b64encode(proxy).decode('ascii'), 'proxyMime': 'video/mp4' if video else 'audio/wav', 'toolchain': run(['ffmpeg', '-version']).decode().splitlines()[0]}
