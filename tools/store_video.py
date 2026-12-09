"""Record a short demo video of KidGuard on an emulator for Play Console.

Produces the clip required by three App-content declarations:
  * Accessibility service   -> shows the in-app prominent disclosure + consent
  * VPN service             -> shows the local VPN being enabled after consent
  * Foreground service      -> the same run drives the protection center

The build under test is the debug APK (FLAG_DEBUGGABLE makes the WebView
debuggable), so the driver clicks real DOM nodes over CDP instead of guessing
pixel coordinates. `adb shell screenrecord` captures the screen meanwhile, so
the native Android dialogs (Accessibility settings) are in frame.

Two environment quirks this script has to survive:
  * The emulator renders through swiftshader on a shared CI runner, so the
    *launcher* sometimes throws an "isn't responding" dialog. That dialog is
    drawn by the system above every app and covers the disclosure screens --
    so it is detected through a uiautomator dump and dismissed by tapping
    "Wait" before recording starts and between scenes.
  * Recording only starts after the WebView reports an interactive DOM, so the
    clip never opens on a black splash screen.
"""
import asyncio
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

import websockets

PACKAGE = 'com.kidguard.app'
REMOTE_MP4 = '/sdcard/kidguard-demo.mp4'
REMOTE_XML = '/sdcard/kg_ui.xml'

# Arabic UI strings (the app defaults to Arabic).
NEXT = '\u0627\u0644\u062a\u0627\u0644\u064a'                       # "next"
GOT_IT = '\u0641\u0647\u0645\u062a'                                  # "got it"
TAB_APPS = '\u0627\u0644\u062a\u0637\u0628\u064a\u0642\u0627\u062a' # "apps"
TAB_WEB = '\u0627\u0644\u0645\u0648\u0627\u0642\u0639'               # "websites"
TAB_GATE = '\u0627\u0644\u0628\u0648\u0627\u0628\u0629'              # "gate"
TAB_CENTER = '\u0645\u0631\u0643\u0632 \u0627\u0644\u062d\u0645\u0627\u064a\u0629'  # "protection center"
TAB_MAP = '\u0627\u0644\u062e\u0631\u064a\u0637\u0629 \u0648\u0627\u0644\u0645\u0648\u0642\u0639'  # "map & location"
TAB_ZONES = '\u0627\u0644\u0645\u0646\u0627\u0637\u0642 \u0627\u0644\u0622\u0645\u0646\u0629'  # "safe zones" (label carries a count)
ADD_ZONE = '\u0625\u0636\u0627\u0641\u0629 \u0645\u0646\u0637\u0642\u0629 \u0622\u0645\u0646\u0629 \u062c\u062f\u064a\u062f\u0629'  # "add a new safe zone"
SAVE_ZONE = '\u062d\u0641\u0638 \u0627\u0644\u0645\u0646\u0637\u0642\u0629'  # "save zone"
WEB_TOGGLE = '\u0641\u0644\u062a\u0631\u0629 \u0627\u0644\u0645\u0648\u0627\u0642\u0639'  # "web filtering"
OPEN_A11Y = '\u0641\u062a\u062d \u0625\u0639\u062f\u0627\u062f\u0627\u062a \u0625\u0645\u0643\u0627\u0646\u064a\u0629 \u0627\u0644\u0648\u0635\u0648\u0644'  # "open accessibility settings"
AGREE = '\u0623\u0648\u0627\u0641\u0642\u060c \u062a\u0627\u0628\u0639'  # "I agree, continue"

A11Y_COMPONENT = 'com.kidguard.app/com.kidguard.app.AppGateService'


def adb(*args, check=True):
    r = subprocess.run(['adb', *args], capture_output=True)
    if check and r.returncode != 0:
        raise RuntimeError('adb %s failed: %s' % (' '.join(args), r.stderr.decode('utf-8', 'replace')))
    return r.stdout.decode('utf-8', 'replace')


def dismiss_anr():
    """Tap 'Wait' on a system 'isn't responding' dialog, if one is showing.

    The dialog belongs to the launcher (or system UI), not to KidGuard, and it
    is drawn above every window -- left alone it hides the whole recording.
    """
    try:
        adb('shell', 'uiautomator', 'dump', REMOTE_XML, check=False)
        xml = adb('shell', 'cat', REMOTE_XML, check=False)
    except Exception:
        return False
    if 'responding' not in xml:
        return False
    m = re.search(r'text="Wait"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml)
    if not m:
        m = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"[^>]*text="Wait"', xml)
    if not m:
        return False
    x1, y1, x2, y2 = (int(v) for v in m.groups())
    adb('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2), check=False)
    time.sleep(1.0)
    print('dismissed a system ANR dialog')
    return True


def wait_for_android_text(needle, timeout=30):
    """Block until the *native* screen shows `needle` (uiautomator dump).

    The CI emulator takes several seconds to paint the Accessibility settings
    screen; without this wait the recording shows a blank white page instead of
    the KidGuard toggle that the declaration has to prove.
    """
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            adb('shell', 'uiautomator', 'dump', REMOTE_XML, check=False)
            xml = adb('shell', 'cat', REMOTE_XML, check=False)
            if needle in xml:
                return True
        except Exception:
            pass
        time.sleep(1.2)
    return False


def start_recording():
    """Start screenrecord natively (no --size: scaling squashes the frame)."""
    proc = subprocess.Popen(
        ['adb', 'shell', 'screenrecord', '--bit-rate', '5000000',
         '--time-limit', '180', REMOTE_MP4],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(2.0)
    return proc


def stop_recording(local_path):
    adb('shell', 'pkill', '-INT', 'screenrecord', check=False)
    time.sleep(3.0)
    adb('pull', REMOTE_MP4, local_path, check=False)
    adb('shell', 'rm', '-f', REMOTE_MP4, REMOTE_XML, check=False)
    return os.path.exists(local_path) and os.path.getsize(local_path) > 0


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
    out = sys.argv[1] if len(sys.argv) > 1 else 'store-assets/video/kidguard-demo.mp4'
    os.makedirs(os.path.dirname(out) or '.', exist_ok=True)

    page = wait_for_devtools()
    print('attached to:', page.get('title'), page.get('url'))

    rec = None
    try:
        async with websockets.connect(page['webSocketDebuggerUrl'], max_size=64 * 1024 * 1024) as ws:
            seq = 0

            async def send(method, params=None):
                nonlocal seq
                seq += 1
                await ws.send(json.dumps({'id': seq, 'method': method, 'params': params or {}}))
                while True:
                    msg = json.loads(await ws.recv())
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
                    'expression': expr, 'returnByValue': True, 'awaitPromise': True})
                result = r.get('result', {})
                if 'exceptionDetails' in result:
                    raise RuntimeError('JS exception: ' + json.dumps(result['exceptionDetails'])[:200])
                return result.get('result', {}).get('value')

            async def click_text(text):
                expr = """
(function(){
  var t = %s;
  var els = document.querySelectorAll('button, [role=tab], a');
  for (var i = 0; i < els.length; i++) {
    if ((els[i].innerText || '').trim() === t) { els[i].click(); return 'ok'; }
  }
  return 'miss';
})()
""" % json.dumps(text)
                return await evaluate(expr)

            async def click_aria(label):
                expr = """
(function(){
  var t = %s;
  var els = document.querySelectorAll('[role=switch], button[aria-label], input[aria-label]');
  for (var i = 0; i < els.length; i++) {
    if ((els[i].getAttribute('aria-label') || '') === t) { els[i].click(); return 'ok'; }
  }
  return 'miss';
})()
""" % json.dumps(label)
                return await evaluate(expr)

            async def click_text_prefix(prefix):
                """Click the first button whose label starts with `prefix`.

                Some tab labels are followed by a live counter ("safe zones (2)"),
                so an exact match would miss them.
                """
                expr = """
(function(){
  var p = %s;
  var els = document.querySelectorAll('button, [role=tab], a');
  for (var i = 0; i < els.length; i++) {
    var t = (els[i].innerText || '').trim();
    if (t.indexOf(p) === 0) { els[i].click(); return 'ok'; }
  }
  return 'miss';
})()
""" % json.dumps(prefix)
                return await evaluate(expr)

            async def wait_for(js, timeout, interval=0.75):
                deadline = time.time() + timeout
                while time.time() < deadline:
                    try:
                        if await evaluate(js):
                            return True
                    except RuntimeError:
                        pass
                    await asyncio.sleep(interval)
                return False

            async def block_a_launchable_app():
                """Block one installed app through the real UI and return its package.

                The row toggle is the only way to change the rule for the native
                gate, so the demo has to click it rather than write storage. The
                package name is read back from the row so the driver can launch
                exactly that app afterwards.
                """
                expr = r"""
(function(){
  var prefer = ['chrome','youtube','clock','calendar','photo','contacts','calculator','maps'];
  var lis = document.querySelectorAll('li');
  var best = null, bestScore = -1;
  for (var i = 0; i < lis.length; i++) {
    var li = lis[i];
    var btn = li.querySelector('button[aria-label]');
    if (!btn) continue;
    var pkgEl = li.querySelector('.font-mono');
    var pkg = pkgEl ? (pkgEl.textContent || '').trim() : '';
    if (!pkg || pkg.indexOf('.') === -1) continue;
    var score = 0, low = pkg.toLowerCase();
    for (var j = 0; j < prefer.length; j++) {
      if (low.indexOf(prefer[j]) !== -1) { score = 100 - j; break; }
    }
    if (score > bestScore) { bestScore = score; best = { btn: btn, pkg: pkg }; }
  }
  if (!best) return 'none';
  best.btn.click();
  return best.pkg;
})()
"""
                return await evaluate(expr)

            await send('Page.enable')
            await send('Runtime.enable')

            if not await wait_for(
                    "(function(){var e=document.querySelectorAll('button,[role=tab],a');"
                    "for(var i=0;i<e.length;i++){if((e[i].innerText||'').trim()===%s)return true;}"
                    "return false;})()" % json.dumps(NEXT), 180):
                raise RuntimeError('app UI never became interactive')

            # Everything below must be in frame, so clear any system dialog and
            # let the first screen paint before the recorder starts.
            for _ in range(3):
                if not dismiss_anr():
                    break
            await asyncio.sleep(2.5)
            rec = start_recording()

            # 1. Onboarding: walk to the consent page and hold on it. The page
            #    titles are checked (not just a sleep) because a click can land
            #    while React is still swapping the page out.
            await click_text(NEXT)
            await wait_for("document.body.innerText.indexOf(%s) !== -1" % json.dumps('ما لا يفعله'), 12)
            await asyncio.sleep(2.0)
            await click_text(NEXT)
            if not await wait_for("document.body.innerText.indexOf(%s) !== -1" % json.dumps('إفصاح'), 8):
                await click_text(NEXT)
                await wait_for("document.body.innerText.indexOf(%s) !== -1" % json.dumps('إفصاح'), 8)
            await asyncio.sleep(4.0)       # "Consent and disclosure" page stays readable
            await click_text(GOT_IT)
            await asyncio.sleep(1.8)

            # 2. Protection center.
            await click_text(TAB_APPS)
            await asyncio.sleep(2.2)

            # 3. Accessibility: the card lives in the Gate tab.
            await click_text(TAB_GATE)
            await asyncio.sleep(2.4)
            if await click_text(OPEN_A11Y) == 'ok':
                await asyncio.sleep(5.5)   # in-app prominent disclosure, long enough to read
                await click_text(AGREE)
                # Wait for the real Accessibility list (not a blank frame) before
                # flipping the service on, so the "KidGuard — On" row is filmed.
                wait_for_android_text('Accessibility')
                await asyncio.sleep(2.0)
                adb('shell', 'settings', 'put', 'secure', 'enabled_accessibility_services',
                    A11Y_COMPONENT, check=False)
                adb('shell', 'settings', 'put', 'secure', 'accessibility_enabled', '1', check=False)
                await asyncio.sleep(4.0)   # row flips to "KidGuard  On"
                adb('shell', 'input', 'keyevent', '4', check=False)  # BACK to the app
                await asyncio.sleep(3.0)   # card flips to "service is on"
            else:
                print('warning: accessibility button not found')

            # 4. Web filtering (local VPN): disclosure -> consent -> enabled.
            dismiss_anr()
            await click_text(TAB_WEB)
            await asyncio.sleep(2.4)
            if await click_aria(WEB_TOGGLE) == 'ok':
                await asyncio.sleep(5.5)   # in-app prominent disclosure, long enough to read
                await click_text(AGREE)
                await asyncio.sleep(4.5)   # VPN starts (consent is pre-granted via appops)
            else:
                print('warning: web filter toggle not found')

            await asyncio.sleep(2.0)       # hold on the enabled state + VPN key in status bar

            # The foreground-service declaration asks for evidence that the
            # long-running service is user-visible: pull down the shade and let
            # the permanent notification be read.
            adb('shell', 'cmd', 'statusbar', 'expand-notifications', check=False)
            await asyncio.sleep(3.0)
            adb('shell', 'cmd', 'statusbar', 'collapse', check=False)
            await asyncio.sleep(1.0)

            # 5. Geofencing: the location foreground service exists for the safe
            #    zones, so the map (child position) is filmed, then a zone is
            #    actually created through the real form and lands in the list.
            await click_text(TAB_MAP)
            await asyncio.sleep(4.0)       # map + child marker + zone circles
            await click_text_prefix(TAB_ZONES)
            await asyncio.sleep(1.8)
            if await click_text(ADD_ZONE) == 'ok':
                await asyncio.sleep(2.0)   # form: name, coordinates, radius
                await click_text(SAVE_ZONE)
                await asyncio.sleep(2.6)   # zone card with radius + active state
            else:
                print('warning: add-safe-zone button not found')
            await click_text(TAB_CENTER)
            await asyncio.sleep(1.8)

            # 6. A blocked app is opened and the native block screen appears --
            #    the last item the Accessibility declaration asks for.
            dismiss_anr()
            await click_text(TAB_APPS)
            await asyncio.sleep(2.0)
            pkg = await block_a_launchable_app()
            print('blocked package:', pkg)
            if pkg and pkg != 'none':
                await asyncio.sleep(2.0)        # rule is written to the native gate
                launch = ['shell', 'monkey', '-p', pkg, '-c', 'android.intent.category.LAUNCHER', '1']
                adb(*launch, check=False)
                # The gate closes the blocked app with GLOBAL_ACTION_HOME and then
                # presents BlockActivity. On a slow emulator the HOME transition
                # can land on top of it, so the app is opened a second time --
                # the gate dedups rapid repeats, and the second pass is filmed.
                await asyncio.sleep(3.0)
                adb(*launch, check=False)
                await asyncio.sleep(4.5)        # gate overlay appears over the app
                await asyncio.sleep(3.0)        # hold so the block screen is legible
            else:
                print('warning: no launchable app row found to block')

            print('sequence done')
    finally:
        ok = stop_recording(out) if rec else False
        print('video saved:', out, ok, os.path.getsize(out) if os.path.exists(out) else 0)

    return 0 if os.path.exists(out) and os.path.getsize(out) > 0 else 1


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))
