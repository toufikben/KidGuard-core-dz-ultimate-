"""Record six short story-style promo clips of KidGuard (CI emulator).

Each clip is a tiny self-contained story told through the real UI:
  S1 first-phone     onboarding -> disclosure -> enable gate -> block screen
  S2 bedtime         schedule -> clock into window -> schedule block
  S3 extra-time      daily limit -> block -> child asks -> parent approves
  S4 safe-zone-alert zone created -> child steps out -> alert -> back in
  S5 safe-browsing   VPN disclosure -> filter on -> shade notification
  S6 parent-tour     dashboard tour: protection, gate, map, zones, health

Title/end cards are generated separately (tools/make_cards.py) and spliced
by story_run.sh with ffmpeg. Everything renders in GitHub Actions.
"""
import asyncio
import json
import os
import re
import subprocess
import sys
import time
import urllib.request

import websockets

PACKAGE = 'com.kidguard.app'
A11Y_COMPONENT = 'com.kidguard.app/com.kidguard.app.AppGateService'
REMOTE_XML = '/sdcard/kg_story_ui.xml'
BASE = (36.7538, 3.0588)

NEXT = 'التالي'
GOT_IT = 'فهمت'
AGREE = 'أوافق، تابع'
OPEN_A11Y = 'فتح إعدادات إمكانية الوصول'
BLOCKED_TITLE = 'هذا التطبيق غير متاح الآن'
BLOCK_HOME = 'العودة إلى الشاشة الرئيسية'
ASK_EXTRA = 'طلب وقت إضافي من الوالد'


def adb(*args, check=False):
    r = subprocess.run(['adb', *args], capture_output=True)
    if check and r.returncode != 0:
        raise RuntimeError('adb %s failed: %s' % (' '.join(args), r.stderr.decode('utf-8', 'replace')[:200]))
    return r.stdout.decode('utf-8', 'replace')


def ui_dump():
    adb('shell', 'uiautomator', 'dump', REMOTE_XML)
    return adb('shell', 'cat', REMOTE_XML)


def dump_contains(s):
    try:
        return s in ui_dump()
    except Exception:
        return False


def wait_android_text(needle, timeout=30):
    deadline = time.time() + timeout
    while time.time() < deadline:
        xml = ui_dump()
        if 'responding' in xml:
            dismiss_anr()
            xml = ui_dump()
        if needle in xml:
            return True
        time.sleep(1.2)
    return False


def android_tap(text):
    xml = ui_dump()
    m = re.search(r'text="%s"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"' % re.escape(text), xml)
    if not m:
        m = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"[^>]*text="%s"' % re.escape(text), xml)
    if not m:
        return False
    x1, y1, x2, y2 = (int(v) for v in m.groups())
    adb('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))
    return True


def geo_fix(lat, lng):
    adb('emu', 'geo', 'fix', str(lng), str(lat))


def start_recording(remote):
    subprocess.Popen(
        ['adb', 'shell', 'screenrecord', '--bit-rate', '4000000',
         '--time-limit', '150', remote],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(2.0)


def stop_recording(remote, local):
    adb('shell', 'pkill', '-INT', 'screenrecord')
    time.sleep(3.0)
    adb('pull', remote, local)
    adb('shell', 'rm', '-f', remote)
    return os.path.exists(local) and os.path.getsize(local) > 0


def dismiss_anr():
    """Tap 'Wait' on a system "isn't responding" dialog if one is showing."""
    try:
        xml = ui_dump()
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
    adb('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))
    time.sleep(1.5)
    print('dismissed system ANR dialog', flush=True)
    return True

def wait_for_devtools(timeout=90):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen('http://127.0.0.1:9222/json', timeout=5) as r:
                targets = json.loads(r.read())
            pages = [t for t in targets if t.get('type') == 'page']
            if pages:
                return pages[0]
        except Exception:
            pass
        time.sleep(2)
    raise RuntimeError('WebView devtools never became reachable')


async def main():
    out_dir = sys.argv[1] if len(sys.argv) > 1 else 'story-videos'
    os.makedirs(out_dir, exist_ok=True)
    page = wait_for_devtools()
    print('attached:', page.get('title'))

    async with websockets.connect(page['webSocketDebuggerUrl'], max_size=64 * 1024 * 1024) as ws:
        seq = 0

        async def send(method, params=None):
            nonlocal seq
            seq += 1
            my_id = seq
            await ws.send(json.dumps({'id': my_id, 'method': method, 'params': params or {}}))
            while True:
                msg = json.loads(await ws.recv())
                if msg.get('method') == 'Page.javascriptDialogOpening':
                    await ws.send(json.dumps({
                        'id': 900000 + my_id,
                        'method': 'Page.handleJavaScriptDialog',
                        'params': {'accept': True}}))
                    continue
                if msg.get('id') == my_id:
                    return msg

        async def ev(expr):
            r = await send('Runtime.evaluate', {
                'expression': expr, 'returnByValue': True, 'awaitPromise': True})
            result = r.get('result', {})
            if 'exceptionDetails' in result:
                raise RuntimeError('JS: ' + json.dumps(result['exceptionDetails'])[:200])
            return result.get('result', {}).get('value')

        async def click_text(text):
            expr = """
(function(){
  var t = %s;
  var els = document.querySelectorAll('button, [role=tab], a, summary');
  for (var i = 0; i < els.length; i++) {
    if ((els[i].innerText || '').trim() === t && els[i].offsetParent !== null) { els[i].click(); return 'ok'; }
  }
  return 'miss';
})()""" % json.dumps(text)
            return await ev(expr) == 'ok'

        async def click_prefix(prefix):
            expr = """
(function(){
  var p = %s;
  var els = document.querySelectorAll('button, [role=tab], a');
  for (var i = 0; i < els.length; i++) {
    var t = (els[i].innerText || '').trim();
    if (t.indexOf(p) === 0 && els[i].offsetParent !== null) { els[i].click(); return 'ok'; }
  }
  return 'miss';
})()""" % json.dumps(prefix)
            return await ev(expr) == 'ok'

        async def click_aria(label):
            expr = """
(function(){
  var t = %s;
  var els = document.querySelectorAll('button[aria-label], [role=switch][aria-label]');
  for (var i = 0; i < els.length; i++) {
    if (els[i].getAttribute('aria-label') === t) { els[i].click(); return 'ok'; }
  }
  return 'miss';
})()""" % json.dumps(label)
            return await ev(expr) == 'ok'

        async def wait_text(text, timeout=25):
            deadline = time.time() + timeout
            while time.time() < deadline:
                try:
                    if await ev("document.body && document.body.innerText.indexOf(%s) !== -1" % json.dumps(text)):
                        return True
                except RuntimeError:
                    pass
                await asyncio.sleep(0.7)
            return False

        async def scroll_down(pixels=600):
            await ev("window.scrollBy(0, %d)" % pixels)

        REACT_SET = """
(function(el, v){
  if (!el) return 'miss';
  var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype
            : el.tagName === 'SELECT' ? HTMLSelectElement.prototype
            : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
  el.dispatchEvent(new Event('input', {bubbles: true}));
  el.dispatchEvent(new Event('change', {bubbles: true}));
  el.focus();
  return 'ok:' + el.value;
})"""

        async def set_limit_zero(pkg):
            await ev("(function(){var set=%s;var ds=document.querySelectorAll('details');for(var i=0;i<ds.length;i++){if((ds[i].innerText||'').indexOf('حدود الوقت')!==-1){var s=ds[i].querySelector('select');if(s)return set(s,'%s');}}return 'miss';})()" % (REACT_SET, pkg))
            await asyncio.sleep(1.8)
            await ev("(function(){var set=%s;var all=document.querySelectorAll('*');for(var i=0;i<all.length;i++){var t=all[i].innerText||'';if(t.indexOf('%s')!==-1&&t.indexOf('الحد اليومي')!==-1){var inp=all[i].querySelector('input[type=number]');if(inp)return set(inp,'0');}}return 'miss';})()" % (REACT_SET, pkg))
            await asyncio.sleep(1.2)

        await send('Page.enable')
        await send('Runtime.enable')
        await wait_text(NEXT, 120)
        await ev("window.confirm = () => true; window.alert = () => {};")  # recordings must never stall on a native dialog
        await asyncio.sleep(2.5)
        results = []

        def finish(key, remote):
            local = os.path.join(out_dir, f'raw-{key}.mp4')
            ok = stop_recording(remote, local)
            print(key, 'recorded:', ok, flush=True)
            results.append((key, ok))

        # ---- S1: first phone -------------------------------------------------
        try:
            remote = '/sdcard/story-s1.mp4'
            adb('shell', 'am', 'start', '-n', f'{PACKAGE}/.MainActivity')
            await asyncio.sleep(2.5)
            dismiss_anr()
            start_recording(remote)
            await click_text(NEXT)
            await wait_text('ما لا يفعله التطبيق', 12)
            await asyncio.sleep(2.4)
            await click_text(NEXT)
            await wait_text('موافقة وإفصاح واضح', 12)
            await asyncio.sleep(2.4)
            await click_text(GOT_IT)
            await asyncio.sleep(2.0)
            await click_text('البوابة')
            await asyncio.sleep(2.0)
            await click_text(OPEN_A11Y)
            await asyncio.sleep(3.2)
            await click_text(AGREE)
            wait_android_text('Accessibility', 30)
            await asyncio.sleep(2.0)
            adb('shell', 'settings', 'put', 'secure', 'enabled_accessibility_services', A11Y_COMPONENT)
            adb('shell', 'settings', 'put', 'secure', 'accessibility_enabled', '1')
            await asyncio.sleep(2.0)
            adb('shell', 'input', 'keyevent', '4')
            await asyncio.sleep(2.2)
            await click_text('التطبيقات')
            await asyncio.sleep(1.8)
            await click_aria('احجب Chrome')
            await asyncio.sleep(2.2)
            adb('shell', 'monkey', '-p', 'com.android.chrome', '-c', 'android.intent.category.LAUNCHER', '1')
            if not wait_android_text(BLOCKED_TITLE, 25):
                adb('shell', 'monkey', '-p', 'com.android.chrome', '-c', 'android.intent.category.LAUNCHER', '1')
                wait_android_text(BLOCKED_TITLE, 20)
            await asyncio.sleep(3.5)
            android_tap(BLOCK_HOME)
            await asyncio.sleep(1.8)
            finish('s1-first-phone', remote)
        except Exception as e:
            print('CLIP FAILED', repr(e)[:220], flush=True)
            try:
                stop_recording(remote, os.path.join(out_dir, 'raw-s1-first-phone.mp4'))
            except Exception:
                pass
        adb('shell', 'am', 'start', '-n', f'{PACKAGE}/.MainActivity')
        await asyncio.sleep(3.0)

        # ---- S2: bedtime schedule -------------------------------------------
        try:
            remote = '/sdcard/story-s2.mp4'
            dismiss_anr()
            # move the emulator clock into the window (21:30-06:30)
            adb('root')
            await asyncio.sleep(2.0)
            adb('wait-for-device')
            _pid = adb('shell', 'pidof', PACKAGE).strip().split()
            if _pid:
                adb('forward', 'tcp:9222', f'localabstract:webview_devtools_remote_{_pid[0]}')
            try:
                await ws.close()
            except Exception:
                pass
            _page = wait_for_devtools(30)
            ws = await websockets.connect(_page['webSocketDebuggerUrl'], max_size=64 * 1024 * 1024)
            await send('Page.enable')
            await send('Runtime.enable')
            await asyncio.sleep(2.0)
            now = time.localtime()
            fmt = time.strftime('%m%d%H%M%Y.00', now)
            adb('shell', 'settings', 'put', 'global', 'auto_time', '0')
            adb('shell', 'date', fmt[:4] + '2205' + fmt[8:])
            await asyncio.sleep(1.5)
            start_recording(remote)
            await click_text('مركز الحماية')
            await asyncio.sleep(1.6)
            await click_text('الجداول')
            await asyncio.sleep(2.0)
            await click_text('جدول جديد')
            await asyncio.sleep(3.0)  # schedule card (confirm auto-accepted)
            adb('shell', 'am', 'start', '-n', f'{PACKAGE}/.MainActivity')
            await asyncio.sleep(1.5)
            adb('shell', 'monkey', '-p', 'com.android.chrome', '-c', 'android.intent.category.LAUNCHER', '1')
            wait_android_text(BLOCKED_TITLE, 25)
            await asyncio.sleep(3.5)
            android_tap(BLOCK_HOME)
            await asyncio.sleep(1.5)
            finish('s2-bedtime', remote)
            now = time.localtime()
            adb('shell', 'date', time.strftime('%m%d%H%M%Y.%S', now))
            adb('shell', 'settings', 'put', 'global', 'auto_time', '1')
        except Exception as e:
            print('CLIP FAILED', repr(e)[:220], flush=True)
            try:
                stop_recording(remote, os.path.join(out_dir, 'raw-s2-bedtime.mp4'))
            except Exception:
                pass
        adb('shell', 'am', 'start', '-n', f'{PACKAGE}/.MainActivity')
        await asyncio.sleep(3.0)

        # ---- S3: extra-time request ------------------------------------------
        try:
            remote = '/sdcard/story-s3.mp4'
            adb('shell', 'am', 'start', '-n', f'{PACKAGE}/.MainActivity')
            await asyncio.sleep(2.5)
            dismiss_anr()
            start_recording(remote)
            await click_text('مركز الحماية')
            await asyncio.sleep(1.6)
            await click_text('التطبيقات')
            await asyncio.sleep(1.8)
            await click_prefix('حدود الوقت لكل تطبيق')
            await asyncio.sleep(1.5)
            await set_limit_zero('com.android.chrome')
            await asyncio.sleep(1.5)
            adb('shell', 'am', 'start', '-n', f'{PACKAGE}/.MainActivity')
            await asyncio.sleep(1.5)
            adb('shell', 'monkey', '-p', 'com.android.chrome', '-c', 'android.intent.category.LAUNCHER', '1')
            for _ in range(14):
                if dump_contains(ASK_EXTRA):
                    break
                await asyncio.sleep(1.5)
            await asyncio.sleep(2.0)  # ask button readable
            android_tap(ASK_EXTRA)
            await asyncio.sleep(2.0)  # sent state
            android_tap(BLOCK_HOME)
            await asyncio.sleep(1.5)
            adb('shell', 'am', 'start', '-n', f'{PACKAGE}/.MainActivity')
            await asyncio.sleep(3.0)
            await click_text('مركز الحماية')
            await asyncio.sleep(1.8)
            await click_text('التطبيقات')
            await asyncio.sleep(2.5)  # bonus request card
            await ev("(function(){var lis=document.querySelectorAll('li');for(var i=0;i<lis.length;i++){if((lis[i].innerText||'').indexOf('com.android.chrome')!==-1){var bs=lis[i].querySelectorAll('button');for(var j=0;j<bs.length;j++){if((bs[j].innerText||'').trim()==='موافقة'){bs[j].click();return 'ok';}}}}return 'miss';})()")
            await asyncio.sleep(2.5)
            adb('shell', 'monkey', '-p', 'com.android.chrome', '-c', 'android.intent.category.LAUNCHER', '1')
            await asyncio.sleep(3.5)  # Chrome opens within bonus now
            finish('s3-extra-time', remote)
        except Exception as e:
            print('CLIP FAILED', repr(e)[:220], flush=True)
            try:
                stop_recording(remote, os.path.join(out_dir, 'raw-s3-extra-time.mp4'))
            except Exception:
                pass
        adb('shell', 'input', 'keyevent', '3')
        await asyncio.sleep(1.0)
        adb('shell', 'am', 'start', '-n', f'{PACKAGE}/.MainActivity')
        await asyncio.sleep(3.0)

        # ---- S4: safe-zone alert ---------------------------------------------
        try:
            remote = '/sdcard/story-s4.mp4'
            adb('shell', 'am', 'start', '-n', f'{PACKAGE}/.MainActivity')
            await asyncio.sleep(2.5)
            dismiss_anr()
            start_recording(remote)
            await click_prefix('الخريطة والموقع')
            await asyncio.sleep(3.5)
            await click_prefix('المناطق الآمنة')
            await asyncio.sleep(2.0)
            await click_prefix('إضافة منطقة آمنة جديدة')
            await asyncio.sleep(2.0)
            await ev("(function(){var bs=document.querySelectorAll('button');for(var i=0;i<bs.length;i++){if((bs[i].innerText||'').trim()==='500م'){bs[i].click();return 'ok';}}return 'miss';})()")
            await asyncio.sleep(1.2)
            await click_text('حفظ المنطقة')
            await asyncio.sleep(2.5)
            for i in range(7):
                geo_fix(BASE[0] + 0.0004 * (i + 1), BASE[1])
                await asyncio.sleep(2.0)
            await click_prefix('سجل التنبيهات')
            await asyncio.sleep(3.5)  # exit alert row
            geo_fix(BASE[0], BASE[1])
            await asyncio.sleep(3.0)  # back inside
            finish('s4-safe-zone', remote)
        except Exception as e:
            print('CLIP FAILED', repr(e)[:220], flush=True)
            try:
                stop_recording(remote, os.path.join(out_dir, 'raw-s4-safe-zone.mp4'))
            except Exception:
                pass

        # ---- S5: safe browsing ------------------------------------------------
        try:
            remote = '/sdcard/story-s5.mp4'
            adb('shell', 'am', 'start', '-n', f'{PACKAGE}/.MainActivity')
            await asyncio.sleep(2.5)
            dismiss_anr()
            start_recording(remote)
            await click_text('مركز الحماية')
            await asyncio.sleep(1.6)
            await click_text('المواقع')
            await asyncio.sleep(2.0)
            await click_aria('فلترة المواقع')
            await asyncio.sleep(1.5)
            await wait_text('قبل تفعيل فلترة المواقع', 15)
            await asyncio.sleep(2.8)
            await click_text(AGREE)
            await asyncio.sleep(4.0)
            await click_aria('مقامرة')
            await asyncio.sleep(1.5)
            adb('shell', 'cmd', 'statusbar', 'expand-notifications')
            await asyncio.sleep(3.5)
            adb('shell', 'cmd', 'statusbar', 'collapse')
            await asyncio.sleep(1.5)
            finish('s5-safe-browsing', remote)
        except Exception as e:
            print('CLIP FAILED', repr(e)[:220], flush=True)
            try:
                stop_recording(remote, os.path.join(out_dir, 'raw-s5-safe-browsing.mp4'))
            except Exception:
                pass

        # ---- S6: parent tour ---------------------------------------------------
        try:
            remote = '/sdcard/story-s6.mp4'
            adb('shell', 'am', 'start', '-n', f'{PACKAGE}/.MainActivity')
            await asyncio.sleep(2.5)
            dismiss_anr()
            start_recording(remote)
            await click_text('مركز الحماية')
            await asyncio.sleep(2.0)
            await scroll_down(700)
            await asyncio.sleep(2.0)
            await click_text('البوابة')
            await asyncio.sleep(2.5)
            await scroll_down(700)
            await asyncio.sleep(2.0)
            await click_prefix('الخريطة والموقع')
            await asyncio.sleep(3.5)
            await click_prefix('المناطق الآمنة')
            await asyncio.sleep(2.5)
            await click_prefix('سجل التنبيهات')
            await asyncio.sleep(2.5)
            await click_prefix('مراقب صحة النظام')
            await asyncio.sleep(2.5)
            finish('s6-parent-tour', remote)
        except Exception as e:
            print('CLIP FAILED', repr(e)[:220], flush=True)
            try:
                stop_recording(remote, os.path.join(out_dir, 'raw-s6-parent-tour.mp4'))
            except Exception:
                pass

        for key, ok in results:
            print(key, ok)
    return 0


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))
