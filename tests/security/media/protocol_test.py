"""Protocol injection rejection and temporary master/proxy cleanup."""
import base64
import json
import pathlib
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'apps/converter'))
from vega_converter.media import transcode
from vega_converter.media.render import render


class MediaProtocolTest(unittest.TestCase):
    def test_no_caller_commands_or_filter_strings(self):
        with patch('vega_converter.media.run') as command:
            with self.assertRaises(ValueError):
                transcode({'operation': 'media_import', 'bytes': '', 'mime': 'audio/wav', 'command': 'anything'})
            with self.assertRaises(ValueError):
                render({'operation': 'media_render', 'document': {'content': {'timeline': {'tracks': [{'kind': 'music', 'muted': False, 'volume': '1;movie=/etc/passwd', 'clips': []}]}}}})
            command.assert_not_called()

    def test_cleanup_on_success_and_failure(self):
        factory = tempfile.TemporaryDirectory
        request = {'operation': 'media_import', 'bytes': base64.b64encode(b'RIFFtestWAVEdata').decode(), 'mime': 'audio/wav'}
        with factory(prefix='vega-test-media-') as directory:
            parent = pathlib.Path(directory)
            def temp(**kwargs):
                return factory(dir=parent, **kwargs)
            with patch('vega_converter.media.tempfile.TemporaryDirectory', side_effect=temp):
                with patch('vega_converter.media.run', side_effect=ValueError('invalid codec')):
                    with self.assertRaises(ValueError):
                        transcode(request)
                self.assertEqual(list(parent.iterdir()), [])
                def command(args):
                    if args[0] == 'ffprobe':
                        return json.dumps({'streams': [{'codec_type': 'audio', 'codec_name': 'pcm_s16le', 'sample_rate': '48000', 'channels': 1}], 'format': {'duration': '1'}}).encode()
                    if args[1] == '-version':
                        return b'unit toolchain'
                    pathlib.Path(args[-1]).write_bytes(b'RIFFproxyWAVEdata')
                    return b''
                with patch('vega_converter.media.run', side_effect=command):
                    self.assertIn('proxy', transcode(request))
                self.assertEqual(list(parent.iterdir()), [])


if __name__ == '__main__':
    unittest.main()
