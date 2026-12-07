"""Drive KidGuard on an emulator over CDP and capture Play-ready screenshots.

Runs inside the store-screenshots workflow. The build under test is the debug
APK: Capacitor enables WebView debugging from FLAG_DEBUGGABLE, so the running
DOM can be read and clicked exactly instead of guessing from pixels.

Every screenshot is validated the way Play validates uploads: PNG, no alpha,
shortest side >= 320, longest side <= 3840, aspect no wider than 2:1.
"""
import asyncio
import base64
import json
import os
import struct
import subprocess
import sys
import time
import urllib.error
import urllib.request

import websockets

PACKAGE = 'com.kidguard.app'

# Arabic UI strings (the app defaults to Arabic).
TAB_APPS = '\u0627\u0644\u062a\u0637\u0628\u064a\u0642\u0627\u062a'
TAB_WEB = '\u0627\u0644\u0645\u0648\u0627\u0642\u0639'
TAB_SCHED = '\u0627\u0644\u062c\u062f\u0627\u0648\u0644'
TAB_GATE = '\u0627\u0644\u0628\u0648\u0627\u0628\u0629'
NEXT = '\u0627\u0644\u062a\u0627\u0644\u064a'
GOT_IT = '\u0641\u0647\u0645\u062a'
BLOCK_PREFIX = '\u0627\u062d\u062c\u0628'   # "block"
ADD_SCHEDULE = '\u062c\u062f\u0648\u0644 \u062c\u062f\u064a\u062f'   # "new schedule"
# Section titles that only exist once a tab's content has rendered.
WEB_TITLE = '\u0641\u0644\u062a\u0631\u0629 \u0627\u0644\u0645\u0648\u0627\u0642\u0639'      # "web filtering"
GATE_TITLE = '\u0628\u0648\u0627\u0628\u0629 \u0627\u0644\u0648\u0627\u0644\u062f'           # "parent gate"


def adb(*args, check=True, binary=False):
    r = subprocess.run(['adb', *args], capture_output=True)
    if check and r.returncode != 0:
        raise RuntimeError('adb %s failed: %s' % (' '.join(args), r.stderr.decode('utf-8', 'replace')))
    return r.stdout if binary else r.stdout.decode('utf-8', 'replace')


def png_header(path):
    """Return (width, height, color_type) from the IHDR chunk."""
    with open(path, 'rb') as f:
        head = f.read(26)
    if head[:8] != b'\x89PNG\r\n\x1a\n':
        raise RuntimeError('%s is not a PNG' % path)
    w, h = struct.unpack('>II', head[16:24])
    return w, h, head[25]   # byte 25 is the IHDR colour type


def png_has_alpha(path):
    """True if the PNG stores an alpha channel.

    Play requires a 24-bit PNG with no alpha. Alpha is declared by the IHDR
    colour type (4 = grey+alpha, 6 = RGB+alpha) -- NOT by a tRNS chunk, which
    only carries palette transparency for colour type 3. Checking tRNS (as
    this used to) silently passed every 32-bit RGBA screenshot that Play
    would have rejected."""
    return png_header(path)[2] in (4, 6)


def to_rgb(path):
    """Re-encode a PNG as 24-bit RGB (no alpha) in place."""
    from PIL import Image
    with Image.open(path) as img:
        if img.mode != 'RGB':
            img.convert('RGB').save(path, format='PNG', optimize=True)


def validate(path):
    w, h, color_type = png_header(path)
    problems = []
    if min(w, h) < 320:
        problems.append('short side %d < 320' % min(w, h))
    if max(w, h) > 3840:
        problems.append('long side %d > 3840' % max(w, h))
    if max(w, h) / min(w, h) > 2.0:
        problems.append('aspect %.2f > 2:1' % (max(w, h) / min(w, h)))
    if color_type in (4, 6):
        problems.append('alpha channel (colour type %d)' % color_type)
    print('  %-26s %4dx%-4d ct=%d %6.1f KB  %s' % (
        os.path.basename(path), w, h, color_type, os.path.getsize(path) / 1024.0,
        'OK' if not problems else 'PROBLEM: ' + '; '.join(problems)))
    return not problems


def wait_for_devtools(timeout=90):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen('http://127.0.0.1:9222/json', timeout=5) as r:
                targets = json.loads(r.read())
            pages = [t for t in targets if t.get('type') == 'page']
            if pages:
                return pages[0]
        except (urllib.error.URLError, OSError, ValueError):
            pass
        time.sleep(2)
    raise RuntimeError('WebView devtools never became reachable')


async def main():
    outdir = sys.argv[1] if len(sys.argv) > 1 else 'store-assets/shots'
    os.makedirs(outdir, exist_ok=True)

    page = wait_for_devtools()
    print('attached to:', page.get('title'), page.get('url'))

    async with websockets.connect(page['webSocketDebuggerUrl'], max_size=64 * 1024 * 1024) as ws:
        seq = 0

        async def send(method, params=None):
            nonlocal seq
            seq += 1
            await ws.send(json.dumps({'id': seq, 'method': method, 'params': params or {}}))
            while True:
                msg = json.loads(await ws.recv())
                # A JS confirm()/alert() blocks every evaluate until dismissed.
                # Accept it so a native dialog can never wedge the run.
                if msg.get('method') == 'Page.javascriptDialogOpening':
                    await ws.send(json.dumps({
                        'id': 900000 + seq,
                        'method': 'Page.handleJavaScriptDialog',
                        'params': {'accept': True},
                    }))
                    continue
                if msg.get('id') == seq:
                    return msg

        async def evaluate(expr):
            r = await send('Runtime.evaluate', {
                'expression': expr,
                'returnByValue': True,
                'awaitPromise': True,
            })
            result = r.get('result', {})
            if 'exceptionDetails' in result:
                detail = json.dumps(result['exceptionDetails'])[:200]
                raise RuntimeError('JS exception: ' + detail)
            return result.get('result', {}).get('value')

        async def shot(name):
            r = await send('Page.captureScreenshot', {'format': 'png', 'captureBeyondViewport': False})
            data = base64.b64decode(r['result']['data'])
            path = os.path.join(outdir, name + '.png')
            with open(path, 'wb') as f:
                f.write(data)
            # Chrome emits 32-bit RGBA; Play only accepts 24-bit PNG.
            to_rgb(path)
            return path

        async def click_text(text):
            expr = """
(function(){
  var t = %s;
  var els = document.querySelectorAll('button, [role=tab], a');
  for (var i = 0; i < els.length; i++) {
    var s = (els[i].innerText || '').trim();
    if (s === t) { els[i].click(); return 'ok'; }
  }
  return 'miss';
})()
""" % json.dumps(text)
            return await evaluate(expr)

        async def wait_for(js, timeout, interval=0.75):
            """Poll a JS boolean until it is true.

            The WebView boots and hydrates React asynchronously; clicking before
            that silently does nothing and every capture comes out identical
            (which is exactly how one run emitted five copies of the splash)."""
            deadline = time.time() + timeout
            while time.time() < deadline:
                try:
                    if await evaluate(js):
                        return True
                except RuntimeError:
                    pass
                await asyncio.sleep(interval)
            return False

        async def wait_for_text(text, timeout):
            return await wait_for(
                "(document.body && document.body.innerText || '').indexOf(%s) !== -1"
                % json.dumps(text), timeout)

        async def goto_tab(tab, expect_title):
            await click_text(tab)
            if expect_title:
                await wait_for_text(expect_title, 20)
            await asyncio.sleep(1.2)

        await send('Page.enable')
        await send('Runtime.enable')

        # The onboarding is a full-screen role=dialog overlay (opaque, z-80);
        # the main app's tabs remain mounted behind it, so "a tab exists" or
        # "the page text says التطبيقات" is NOT proof the app is reachable -
        # that mistake left every capture as the same onboarding page. The
        # dialog element itself is the reliable signal.
        dialog_js = "!!document.querySelector('[role=dialog]')"
        if not await wait_for(
                "%s || (function(){var e=document.querySelectorAll('button,[role=tab],a');"
                "for(var i=0;i<e.length;i++){if((e[i].innerText||'').trim()===%s)return true;}"
                "return false;})()" % (dialog_js, json.dumps(NEXT)), 180):
            raise RuntimeError('app UI never became interactive')

        # 1. Dismiss the onboarding overlay (3 pages: next, next, got it).
        for _ in range(15):
            if not await evaluate(dialog_js):
                break
            if await click_text(NEXT) != 'ok':
                await click_text(GOT_IT)
            await asyncio.sleep(1.0)
        if await evaluate(dialog_js):
            raise RuntimeError('onboarding did not complete')

        # 2. Protection Center with the real installed-app list.
        await goto_tab(TAB_APPS, None)
        await asyncio.sleep(1.0)
        paths = [await shot('01-protection-center')]

        # 3. Block two apps so the blocked column proves the feature works.
        await wait_for(
            "(function(){var p=%s;var b=document.querySelectorAll('button[aria-label]');"
            "for(var i=0;i<b.length;i++){if((b[i].getAttribute('aria-label')||'').indexOf(p)===0)return true;}"
            "return false;})()" % json.dumps(BLOCK_PREFIX), 30)
        blocked = 0
        for _ in range(2):
            r = await evaluate("""
(function(){
  var p = %s;
  var btns = document.querySelectorAll('button[aria-label]');
  for (var i = 0; i < btns.length; i++) {
    var a = btns[i].getAttribute('aria-label') || '';
    if (a.indexOf(p) === 0) { btns[i].click(); return a; }
  }
  return 'miss';
})()
""" % json.dumps(BLOCK_PREFIX))
            if r == 'miss':
                break
            blocked += 1
            await asyncio.sleep(1.5)
        print('blocked %d app(s)' % blocked)
        if blocked == 0:
            raise RuntimeError('could not block any app; the list never rendered')
        await asyncio.sleep(1)
        paths.append(await shot('02-apps-blocked'))

        # 4. Schedules, with one schedule created so the tab is not empty.
        await goto_tab(TAB_SCHED, None)
        if await click_text(ADD_SCHEDULE) == 'ok':
            # The confirm() is auto-accepted by send(); give the card time to
            # render before the capture.
            await asyncio.sleep(2.5)
        paths.append(await shot('03-schedules'))

        # 5. Web filtering.
        await goto_tab(TAB_WEB, WEB_TITLE)
        paths.append(await shot('04-web-filter'))

        # 6. Gate / protection signals.
        await goto_tab(TAB_GATE, GATE_TITLE)
        paths.append(await shot('05-gate'))

    bad = 0
    print('\nvalidating %d screenshot(s):' % len(paths))
    for p in paths:
        if not validate(p):
            bad += 1
    if bad:
        print('\n%d screenshot(s) would be rejected by Play' % bad)
        return 1

    # A run where every capture is byte-identical means the driver never
    # reached the app (e.g. it was still on the splash), which otherwise ships
    # five copies of the same non-screen. Catch that here.
    import hashlib
    digests = {hashlib.md5(open(p, 'rb').read()).hexdigest() for p in paths}
    if len(digests) < len(paths):
        print('\n%d of %d screenshots are identical - the driver did not reach '
              'the app' % (len(paths) - len(digests) + 1, len(paths)))
        return 1

    print('\nall screenshots valid and distinct')
    return 0


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))
