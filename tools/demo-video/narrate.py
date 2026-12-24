"""Generates the narration from story.json with a neural voice, one clip per scene.

    python3 tools/demo-video/narrate.py <outDir> [story.json]
    python3 tools/demo-video/narrate.py <outDir> --cab tractor "आगे अंधेरे में धीमा वाहन ..."

Writes outDir/voice/sNN.mp3, outDir/voiceover.m4a (all clips in a row, each followed by a short
pause, and a longer one where the cab speaks) and outDir/beats.json, whose start/end/speechEnd
times record-demo.mjs and build-video.mjs use: each scene lasts exactly as long as its clip.
With --cab, writes only outDir/cab-<mark>.mp3 (the cab's Hindi line, with the words the recording showed).
Needs `pip install edge-tts`. Behind an HTTPS proxy it uses $HTTPS_PROXY.
"""
import asyncio, json, os, subprocess, sys
import edge_tts

D = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else 'demo-out')
HERE = os.path.dirname(os.path.abspath(__file__))
args = sys.argv[2:]
cab_only = args[:1] == ['--cab']
story = json.load(open(os.path.join(HERE, 'story.json') if cab_only or not args else args[0]))
PROXY = os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy')

async def say(text, voice, out, rate='+0%'):
    await edge_tts.Communicate(text, voice, rate=rate, proxy=PROXY).save(out)

def dur(f):
    return float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]))

os.makedirs(os.path.join(D, 'voice'), exist_ok=True)
if cab_only:
    mark, text = args[1], args[2]
    out = os.path.join(D, f'cab-{mark}.mp3')
    asyncio.run(say(text, story['cabVoice'], out, story.get('cabRate', '+0%')))
    print(f'cab line "{mark}": {dur(out):.2f} s')
    sys.exit(0)

# The cab's line is not known before recording (it names the distance). Leave room for the
# longest version of it: the warning and a three-word distance.
sample = os.path.join(D, 'voice', 'cab-sample.mp3')
asyncio.run(say('आगे अंधेरे में धीमा वाहन, आठ सौ मीटर आगे।', story['cabVoice'], sample, story.get('cabRate', '+0%')))
cab_room = dur(sample) + 0.9

beats, clips, t = [], [], 0.0
for i, sc in enumerate(story['scenes']):
    f = os.path.join(D, 'voice', f's{i + 1:02d}.mp3')
    asyncio.run(say(sc['text'], story['voice'], f, story['rate']))
    L = dur(f)
    gap = story['buffer'] + (cab_room if sc.get('cab') else 0)
    beats.append({'beat': i + 1, 'act': sc['act'], 'start': round(t, 3), 'speechEnd': round(t + L, 3), 'end': round(t + L + gap, 3), 'cab': sc.get('cab')})
    clips.append((f, L, gap))
    t += L + gap
    print(f'scene {i + 1:2d} (act {sc["act"]}): {L:5.2f} s speech + {gap:.2f} s')

# One track: clip, silence, clip, silence...
inputs, fc = [], ''
for k, (f, L, gap) in enumerate(clips):
    inputs += ['-i', f]
    fc += f'[{k}:a]aresample=48000,aformat=channel_layouts=mono,apad=pad_dur={gap:.3f}[a{k}];'
fc += ''.join(f'[a{k}]' for k in range(len(clips))) + f'concat=n={len(clips)}:v=0:a=1[out]'
subprocess.check_call(['ffmpeg', '-loglevel', 'error', '-y', *inputs, '-filter_complex', fc, '-map', '[out]', '-c:a', 'aac', '-b:a', '192k', os.path.join(D, 'voiceover.m4a')])
json.dump(beats, open(os.path.join(D, 'beats.json'), 'w'), indent=1, ensure_ascii=False)
print(f'total {t:.1f} s')
