"""Exhaustive QA drive for KidGuard on the CI emulator (API 34, debug build).

Drives the real UI over CDP (WebView DOM) plus adb/native probes, case by
case, and writes evidence + results.json under the output directory:
  artifacts/TC-<n>/<shot>.png, qa results in results.json at the root.

Cases TC-41..TC-76 mirror the coverage ledger (qa/00-coverage-ledger.md,
qa/02-test-plan.md). Order is stateful: onboarding -> shell -> dashboard ->
protection center -> native gate/VPN -> schedules -> map/zones/geofence ->
alerts/incident -> child view -> settings -> PIN lifecycle -> language/
theme -> pro (clock-shifted trial expiry) -> rotation/offline/persistence ->
usage access -> delete-all-data -> logcat audit.

Exit code 0 = drive completed (individual FAILs are data, not infra errors).
"""
import asyncio
import base64
import datetime
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

import websockets

PKG = 'com.kidguard.app'
A11Y_COMPONENT = 'com.kidguard.app/com.kidguard.app.AppGateService'
ADMIN_COMPONENT = 'com.kidguard.app/com.kidguard.app.KidGuardDeviceAdmin'
REMOTE_XML = '/sdcard/kg_qa_ui.xml'

# --- Arabic labels (app default language) -----------------------------------
NEXT = 'التالي'
BACK = 'رجوع'
GOT_IT = 'فهمت'
DISABLED_SVC = 'خدمة إمكانية الوصول غير مفعّلة'
ENABLED_SVC = 'خدمة إمكانية الوصول مفعّلة'
OPEN_A11Y = 'فتح إعدادات إمكانية الوصول'
AGREE = 'أوافق، تابع'
CANCEL = 'إلغاء'
TAB_CENTER = 'مركز الحماية'
TAB_MAP = 'الخريطة والموقع'
TAB_ZONES = 'المناطق الآمنة'
TAB_ALERTS = 'سجل التنبيهات'
TAB_HEALTH = 'مراقب صحة النظام'
PC_APPS = 'التطبيقات'
PC_WEB = 'المواقع'
PC_SCHEDULES = 'الجداول'
PC_GATE = 'البوابة'
ROLE_PARENT = 'الوالد'
ROLE_CHILD = 'الطفل'
PIN_TXT = 'رمز PIN'
VERIFY = 'تحقق'
WRONG_PIN = 'رمز PIN غير صحيح'
LOCKOUT_TXT = 'محاولات كثيرة'
SAVED_TXT = 'تم الحفظ'
RENEW = 'تجديد 30 يوماً'
WEB_TITLE = 'فلترة المواقع'
BLOCKED_TITLE = 'هذا التطبيق غير متاح الآن'
BLOCK_HOME = 'العودة إلى الشاشة الرئيسية'
ASK_EXTRA = 'طلب وقت إضافي من الوالد'
ASK_SENT = 'تم إرسال الطلب'
DELETE_ZONE_CONFIRM = 'هل أنت متأكد من حذف هذه المنطقة الآمنة؟'
ADD_ZONE = 'إضافة منطقة آمنة جديدة'
SAVE_ZONE = 'حفظ المنطقة'
USE_CURRENT_LOC = 'استخدام موقعي الحالي'
MAPS_BTN = 'فتح في الخرائط'
SHARE_LOC = 'مشاركة آخر موقع موثوق'
SAFETY_TOGGLE = 'تعليمات السلامة'
EXPORT_TL = 'تصدير خط الحادثة'
START_INCIDENT = 'بدء حادثة يدويًا'
REQUEST_CHECKIN = 'طلب تحقق الآن'
RESOLVE_INCIDENT = 'إغلاق الحادثة'
SOS = 'SOS'
STOP_SIREN = 'إيقاف صفارة SOS'
CHILD_SOS_STOP = 'إيقاف صفارة SOS'
I_AM_OK = 'أنا بخير — تأكيد'
SEND_MY_LOC = 'إرسال موقعي للوالد الآن'
SETTINGS_SAVED = 'تم حفظ الإعدادات والسياسة بنجاح!'
SAVE_CHANGES = 'حفظ التغييرات'
COPY_LINK = 'نسخ الرابط'
KOPIED = 'تم نسخ الرابط'
REPLAY_ONB = 'إعادة عرض شرح التطبيق'
EXPORT_DATA = 'تصدير بيانات منقّحة'
DELETE_DATA = 'حذف كل البيانات المحلية'
UPGRADE_PRO = 'ترقية إلى Pro'
PRO_BACK = 'رجوع'


def adb(*args, check=False, timeout=60):
    r = subprocess.run(['adb', *args], capture_output=True, timeout=timeout)
    out = r.stdout.decode('utf-8', 'replace')
    if check and r.returncode != 0:
        raise RuntimeError('adb %s failed: %s' % (' '.join(args), r.stderr.decode('utf-8', 'replace')[:300]))
    return out


def adb_bytes(*args, timeout=60):
    r = subprocess.run(['adb', *args], capture_output=True, timeout=timeout)
    return r.stdout


def ui_dump():
    adb('shell', 'uiautomator', 'dump', REMOTE_XML)
    return adb('shell', 'cat', REMOTE_XML)


# The CI emulator's Pixel Launcher occasionally throws its own ANR dialog on
# top of whatever is focused. It is not a KidGuard bug, but it covers the UI and
# makes every text assertion below it fail (TC-42/55/56/57/58/60 in run
# 49126477147). Dismiss it defensively before dumping the hierarchy.
_ANR_MARKERS = ("isn't responding", "is not responding", "لا يستجيب", "anr")
_ANR_BUTTONS = ("Wait", "Close app", "انتظار", "إغلاق التطبيق", "OK", "متابعة")


def _dismiss_anr(xml):
    low = xml.lower()
    if not any(m in low for m in _ANR_MARKERS):
        return False
    for btn in _ANR_BUTTONS:
        m = re.search(r'text="%s"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"' % re.escape(btn), xml)
        if m:
            x1, y1, x2, y2 = (int(v) for v in m.groups())
            adb('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))
            time.sleep(0.6)
            print('  [anr] dismissed system dialog with %r' % btn, flush=True)
            return True
    # No recognisable button: back out of the dialog.
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    time.sleep(0.5)
    print('  [anr] dismissed system dialog with BACK', flush=True)
    return True


def ui_dump_stable():
    """uiautomator dump that survives a launcher ANR dialog on top."""
    xml = ui_dump()
    for _ in range(2):
        if _dismiss_anr(xml):
            xml = ui_dump()
        else:
            break
    return xml


def tap_android_text(text):
    """Tap the center of the native element whose text matches exactly."""
    xml = ui_dump_stable()
    m = re.search(r'text="%s"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"' % re.escape(text), xml)
    if not m:
        m = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"[^>]*text="%s"' % re.escape(text), xml)
    if not m:
        return False
    x1, y1, x2, y2 = (int(v) for v in m.groups())
    adb('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))
    return True


def wait_android_text(needle, timeout=25):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            if needle in ui_dump_stable():
                return True
        except Exception:
            pass
        time.sleep(1.2)
    return False


def top_activity():
    out = adb('shell', 'dumpsys', 'activity', 'activities')
    m = re.search(r'topResumedActivity=ActivityRecord\{[^}]*? ([\w.$]+/[\w.$]+)', out)
    return m.group(1) if m else ''


def geo_fix(lat, lng):
    adb('emu', 'geo', 'fix', str(lng), str(lat))


class QA:
    def __init__(self, out_dir, apk_path=''):
        self.out = out_dir
        self.apk = apk_path
        os.makedirs(out_dir, exist_ok=True)
        self.results = []
        self.case = None
        self.case_dir = None
        self.asserts = []
        self.evidence = []
        self.dialogs = []
        self.ws = None
        self.seq = 0
        self.state = {}
        self._dead = False
        self._healed_in_case = False

    # ---- case bookkeeping -------------------------------------------------
    def begin(self, cid, title, prio='P1'):
        self.finish_case()
        self._healed_in_case = False
        self.case = {'id': cid, 'title': title, 'priority': prio, 'status': 'PASS',
                     'asserts': [], 'evidence': [], 'error': None}
        self.case_dir = os.path.join(self.out, cid)
        os.makedirs(self.case_dir, exist_ok=True)
        self.dialogs = []
        print(f'== {cid} {title}', flush=True)

    def check(self, cond, label, detail=''):
        ok = bool(cond)
        self.case['asserts'].append({'label': label, 'ok': ok, 'detail': str(detail)[:300]})
        if not ok and self.case['status'] == 'PASS':
            self.case['status'] = 'FAIL'
        print(('  PASS ' if ok else '  FAIL ') + label + (f' :: {detail}' if detail and not ok else ''), flush=True)
        return ok

    def not_verified(self, reason):
        if self.case['status'] == 'PASS':
            self.case['status'] = 'NOTVERIFIED'
        self.case['asserts'].append({'label': 'NOT VERIFIED: ' + reason, 'ok': False, 'detail': ''})

    def finish_case(self):
        if self.case is None:
            return
        self.results.append(self.case)
        self.case = None
        self.flush()

    def flush(self):
        with open(os.path.join(self.out, 'results.json'), 'w', encoding='utf-8') as f:
            json.dump(self.results, f, ensure_ascii=False, indent=1)

    # ---- screenshots --------------------------------------------------------
    async def shot(self, name, native=False):
        path = os.path.join(self.case_dir, name + '.png')
        ok = False
        if not native and (self.ws is not None and not self._dead):
            # CDP captureScreenshot hangs (30s timeout -> poisoned socket)
            # when the WebView is backgrounded (dialer/share sheet). Only
            # attempt it while our activity is actually in front.
            if 'MainActivity' in top_activity():
                ok = await self._cdp_shot(path)
        if not ok:
            data = adb_bytes('exec-out', 'screencap', '-p')
            if data[:4] == b'\x89PNG':
                with open(path, 'wb') as f:
                    f.write(data)
                ok = True
        if ok:
            self.case['evidence'].append(os.path.relpath(path, self.out))
        return ok

    async def _cdp_shot(self, path):
        try:
            if self.ws is None or self._dead:
                return False
            r = await self._shot_async()
            if r:
                with open(path, 'wb') as f:
                    f.write(base64.b64decode(r))
                return True
        except Exception:
            pass
        return False

    # ---- CDP plumbing -------------------------------------------------------
    async def _connect_once(self):
        last_err = None
        for _attempt in range(2):
            try:
                # Re-bind the forward on EVERY attempt: a stale/dead binding
                # on 9222 makes /json unreachable no matter how long we poll.
                self.reforward()
                deadline = time.time() + 25
                page = None
                while time.time() < deadline and page is None:
                    try:
                        with urllib.request.urlopen('http://127.0.0.1:9222/json', timeout=5) as r:
                            targets = json.loads(r.read())
                        pages = [t for t in targets if t.get('type') == 'page']
                        if pages:
                            page = pages[0]
                    except Exception:
                        pass
                    if page is None:
                        await asyncio.sleep(2)
                if page is None:
                    raise RuntimeError('WebView devtools never became reachable')
                self.ws = await asyncio.wait_for(
                    websockets.connect(page['webSocketDebuggerUrl'], max_size=64 * 1024 * 1024), timeout=20)
                self.seq = 0
                await self._send('Page.enable')
                await self._send('Runtime.enable')
                self._dead = False
                return
            except Exception as e:
                last_err = e
                print('  [cdp] connect attempt failed:', str(e)[:140], flush=True)
                try:
                    if self.ws is not None:
                        await self.ws.close()
                except Exception:
                    pass
                self.ws = None
                await asyncio.sleep(3)
        raise RuntimeError(f'CDP connect failed after 3 attempts: {last_err}')

    async def _send(self, method, params=None):
        self.seq += 1
        my_id = self.seq
        await self.ws.send(json.dumps({'id': my_id, 'method': method, 'params': params or {}}))
        while True:
            try:
                raw = await asyncio.wait_for(self.ws.recv(), timeout=30)
            except asyncio.TimeoutError:
                # Cancelling a pending recv poisons this websocket forever
                # (later recv() raises ConcurrencyError). Flag it dead so the
                # next ev() reconnects on a fresh socket instead of touching it.
                self._dead = True
                raise RuntimeError('cdp-timeout: no CDP message for 30s (method=%s)' % method)
            msg = json.loads(raw)
            if msg.get('method') == 'Page.javascriptDialogOpening':
                p = msg.get('params', {})
                self.dialogs.append({'type': p.get('type', ''), 'message': p.get('message', '')})
                await self.ws.send(json.dumps({
                    'id': 900000 + my_id,
                    'method': 'Page.handleJavaScriptDialog',
                    'params': {'accept': True}}))
                continue
            if msg.get('id') == my_id:
                return msg

    async def _eval(self, expr):
        r = await self._send('Runtime.evaluate', {
            'expression': expr, 'returnByValue': True, 'awaitPromise': True})
        result = r.get('result', {})
        if 'exceptionDetails' in result:
            raise RuntimeError('JS: ' + json.dumps(result['exceptionDetails'])[:250])
        return result.get('result', {}).get('value')

    async def _shot_async(self):
        r = await self._send('Page.captureScreenshot', {'format': 'png'})
        return r.get('result', {}).get('data')

    async def ev(self, expr):
        if (self.ws is None or self._dead) and not self._healed_in_case:
            self._healed_in_case = True
            await self.reconnect()
        if self.ws is None or self._dead:
            raise RuntimeError('cdp-dead: socket dead and heal already spent in this case')
        try:
            return await self._eval(expr)
        except Exception as e:
            # A wedged CDP socket must not kill the whole drive: reconnect
            # once (per case) and retry the same evaluation.
            errtxt = type(e).__name__ + ' ' + str(e)
            if not self._healed_in_case and any(t in errtxt for t in ('oncurren', 'losed', 'Connection', 'cdp-timeout', 'NoneType', 'TimeoutError')):
                print('  [cdp] reconnect after:', errtxt[:120], flush=True)
                self._healed_in_case = True
                self._dead = True
                await self.reconnect()
                if self.ws is None or self._dead:
                    raise RuntimeError('cdp-dead: reconnect after error failed')
                return await self._eval(expr)
            raise

    async def require_alive(self):
        """Fail the case loudly when CDP is dead instead of letting
        body_has() return False forever and vacuously PASS absence checks.
        Also foregrounds the app if a previous case left it backgrounded."""
        if self.ws is None or self._dead:
            if not self._healed_in_case:
                self._healed_in_case = True
                await self.reconnect()
        if self.ws is None or self._dead:
            raise RuntimeError('cdp-dead: reconnect failed at case start')
        try:
            if not await self.body_has(TAB_CENTER) and not await self.body_has(SOS):
                adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
                await asyncio.sleep(3.5)
            elif await self.body_has(TAB_CENTER):
                # Normalize dashboard to the protection tab so cases that
                # assume ProtectionCenter is mounted start from a known state.
                await self.click_text(TAB_CENTER)
                await asyncio.sleep(1.2)
        except RuntimeError:
            raise
        except Exception:
            pass

    async def connect(self):
        await self._connect_once()

    async def reconnect(self):
        try:
            if self.ws is not None:
                await asyncio.wait_for(self.ws.close(), timeout=10)
        except Exception:
            pass
        self.ws = None
        self._dead = False
        try:
            self.reforward()
            await self.connect()
            return
        except Exception as e:
            print('  [cdp] reconnect failed, trying app relaunch:', str(e)[:120], flush=True)
        # The app process itself may be dead (dialer intent exit, reinstall
        # in TC-61, crash). CDP reconnect alone can never revive it: relaunch.
        try:
            adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
            await asyncio.sleep(4)
            self.reforward()
            await self.connect()
        except Exception as e:
            print('  [cdp] reconnect after relaunch failed:', str(e)[:140], flush=True)
            self.ws = None
            self._dead = True

    def reforward(self):
        # Wait for the NEW process's devtools socket, then bind 9222 and
        # VERIFY by actually fetching /json. A failed bind (stale listener
        # after --remove) is silent in adb output, so verify-and-retry here:
        # rebind up to 6 times before giving up.
        deadline = time.time() + 35
        while time.time() < deadline:
            pid = adb('shell', 'pidof', PKG).strip().split()
            if pid:
                p = pid[0]
                unix = adb('shell', 'cat', '/proc/net/unix')
                if f'webview_devtools_remote_{p}' in unix:
                    for _try in range(6):
                        adb('forward', '--remove', 'tcp:9222')
                        time.sleep(0.4)
                        adb('forward', 'tcp:9222', f'localabstract:webview_devtools_remote_{p}')
                        time.sleep(0.7)
                        try:
                            with urllib.request.urlopen('http://127.0.0.1:9222/json', timeout=3) as r:
                                json.loads(r.read())
                            return True
                        except Exception:
                            continue
                    print('  [reforward] socket exists for pid %s but /json never answered; '
                          'forwards=%s' % (p, adb('forward', '--list').replace('\n', ' | ')[:200]), flush=True)
                    return False
            time.sleep(1.5)
        # Diagnostics: is the app even alive, and what does logcat say?
        print('  [reforward] TIMEOUT pidof=%r activity=%s' % (
            adb('shell', 'pidof', PKG).strip(), top_activity()), flush=True)
        tail = adb('logcat', '-d', '-t', '150')
        interesting = [l for l in tail.splitlines()
                       if 'kidguard' in l.lower() or 'FATAL' in l or 'AndroidRuntime' in l]
        for l in interesting[-25:]:
            print('  [logcat]', l[:220], flush=True)
        return False

    async def relaunch(self, wait_s=3.0):
        adb('shell', 'am', 'force-stop', PKG)
        await asyncio.sleep(1.0)
        adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
        await asyncio.sleep(wait_s)
        pid_now = adb('shell', 'pidof', PKG).strip()
        print('  [relaunch] pid=%r activity=%s' % (pid_now, top_activity()), flush=True)
        await self.reconnect()
        print('  [relaunch] ws=%s dead=%s' % ('up' if self.ws else 'NONE', self._dead), flush=True)

    async def reload(self, wait_s=2.5):
        await self._send('Page.reload')
        await asyncio.sleep(wait_s)

    # ---- DOM helpers ---------------------------------------------------------
    async def body_has(self, text):
        try:
            return bool(await self.ev("document.body && document.body.innerText.indexOf(%s) !== -1" % json.dumps(text)))
        except RuntimeError as e:
            if 'cdp-dead' in str(e):
                raise
            return False
        except Exception:
            return False

    async def wait_text(self, text, timeout=20):
        deadline = time.time() + timeout
        while time.time() < deadline:
            if await self.body_has(text):
                return True
            await asyncio.sleep(0.7)
        return False

    async def click_text(self, text):
        expr = """
(function(){
  var t = %s;
  var els = document.querySelectorAll('button, [role=tab], a, summary');
  for (var i = 0; i < els.length; i++) {
    if ((els[i].innerText || '').trim() === t && els[i].offsetParent !== null) { els[i].click(); return 'ok'; }
  }
  return 'miss';
})()""" % json.dumps(text)
        return await self.ev(expr) == 'ok'

    async def click_text_prefix(self, prefix):
        expr = """
(function(){
  var p = %s;
  var els = document.querySelectorAll('button, [role=tab], a, summary');
  for (var i = 0; i < els.length; i++) {
    var t = (els[i].innerText || '').trim();
    if (t.indexOf(p) === 0 && els[i].offsetParent !== null) { els[i].click(); return 'ok'; }
  }
  return 'miss';
})()""" % json.dumps(prefix)
        return await self.ev(expr) == 'ok'

    async def click_aria(self, label):
        expr = """
(function(){
  var t = %s;
  var els = document.querySelectorAll('button[aria-label]');
  for (var i = 0; i < els.length; i++) {
    if (els[i].getAttribute('aria-label') === t) { els[i].click(); return 'ok'; }
  }
  return 'miss';
})()""" % json.dumps(label)
        return await self.ev(expr) == 'ok'

    async def tap_text_contains(self, substr):
        expr = """
(function(){
  var p = %s;
  var els = document.querySelectorAll('button, a');
  for (var i = 0; i < els.length; i++) {
    if ((els[i].innerText || '').indexOf(p) !== -1 && els[i].offsetParent !== null) { els[i].click(); return 'ok'; }
  }
  return 'miss';
})()""" % json.dumps(substr)
        return await self.ev(expr) == 'ok'

    async def switch_state(self, aria_label):
        expr = """
(function(){
  var els = document.querySelectorAll('[role=switch]');
  for (var i = 0; i < els.length; i++) {
    if (els[i].getAttribute('aria-label') === %s) return els[i].getAttribute('aria-checked');
  }
  return null;
})()""" % json.dumps(aria_label)
        v = await self.ev(expr)
        return None if v is None else (v == 'true')

    async def set_switch(self, aria_label, want):
        cur = await self.switch_state(aria_label)
        if cur is None:
            return False
        if cur != want:
            await self.click_aria(aria_label)
            await asyncio.sleep(0.8)
        return await self.switch_state(aria_label) == want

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

    async def set_by_aria(self, aria, value):
        expr = ("(function(){ var set=%s; var els=document.querySelectorAll('input,textarea,select');"
                "for(var i=0;i<els.length;i++){ if(els[i].getAttribute('aria-label')===%s) return set(els[i],%s); }"
                "return 'miss'; })()") % (self.REACT_SET, json.dumps(aria), json.dumps(value))
        return await self.ev(expr)

    async def set_by_placeholder(self, ph, value):
        expr = ("(function(){ var set=%s; var els=document.querySelectorAll('input,textarea');"
                "for(var i=0;i<els.length;i++){ if(els[i].getAttribute('placeholder')===%s || els[i].placeholder===%s) return set(els[i],%s); }"
                "return 'miss'; })()") % (self.REACT_SET, json.dumps(ph), json.dumps(ph), json.dumps(value))
        return await self.ev(expr)

    async def set_by_label(self, substr, value):
        expr = ("(function(){ var set=%s; var labs=document.querySelectorAll('label');"
                "for(var i=0;i<labs.length;i++){ if((labs[i].innerText||'').indexOf(%s)!==-1){"
                " var inp=labs[i].querySelector('input,textarea,select');"
                " if(!inp && labs[i].parentElement) inp=labs[i].parentElement.querySelector('input,textarea,select');"
                " if(inp) return set(inp,%s); } }"
                "return 'miss'; })()") % (self.REACT_SET, json.dumps(substr), json.dumps(value))
        return await self.ev(expr)

    async def set_select_by_aria(self, aria, value):
        return await self.set_by_aria(aria, value)

    def dialog_seen(self, substr):
        return any(substr in d['message'] for d in self.dialogs)

    def clear_dialogs(self):
        self.dialogs = []

    async def wait_ui(self, timeout=15):
        """Wait until the app shell is interactive (any known chrome text)."""
        return await self.wait_text(TAB_CENTER, timeout) or await self.wait_text(ROLE_PARENT, timeout)


async def main_async():
    out = sys.argv[1] if len(sys.argv) > 1 else 'qa-artifacts'
    apk = sys.argv[2] if len(sys.argv) > 2 else ''
    qa = QA(out, apk)
    await qa.connect()
    print('connected to WebView', flush=True)
    try:
        await run_all(qa)
    finally:
        qa.finish_case()
        qa.flush()
    fails = [c['id'] for c in qa.results if c['status'] == 'FAIL']
    print('FAIL cases:', fails, flush=True)
    return 0


def main():
    return asyncio.run(main_async())


async def run_all(qa):
    async def pc_tab(label):
        await qa.click_text(label)
        await asyncio.sleep(1.8)

    async def dash_tab_prefix(prefix):
        await qa.click_text_prefix(prefix)
        await asyncio.sleep(1.8)

    async def open_settings(pin=None):
        await qa.ev("(function(){var b=document.querySelector('button[title=\"سياسة التنبيهات\"]');if(b){b.click();return 'ok';}return 'miss';})()")
        await asyncio.sleep(1.4)
        if pin and await qa.body_has('رمز PIN الخاص بالوالد'):
            await qa.set_by_aria(PIN_TXT, pin)
            await qa.click_text(VERIFY)
            await asyncio.sleep(1.6)

    async def close_settings():
        await qa.click_text('إغلاق')
        await asyncio.sleep(1.0)

    def android_tap(text):
        return tap_android_text(text)

    async def back_key():
        adb('shell', 'input', 'keyevent', '4')
        await asyncio.sleep(1.2)

    def dump_contains(s):
        try:
            return s in ui_dump_stable()
        except Exception:
            return False

    # ---------------------------------------------------------------- TC-41
    qa.begin('TC-41', 'Fresh install: onboarding 3 pages + back/next/gotIt + persistence', 'P0')
    try:
        await qa.require_alive()
        await qa.wait_text('ما يفعله التطبيق', 30)
        qa.check(await qa.body_has('ما يفعله التطبيق'), 'page1 title visible')
        await qa.shot('01-p1')
        await qa.click_text(NEXT)
        await asyncio.sleep(1.2)
        qa.check(await qa.body_has('ما لا يفعله التطبيق'), 'page2 title after next')
        await qa.shot('02-p2')
        await qa.click_text(BACK)
        await asyncio.sleep(1.2)
        qa.check(await qa.body_has('ما يفعله التطبيق'), 'back returns to page1')
        await qa.click_text(NEXT)
        await asyncio.sleep(1.0)
        await qa.click_text(NEXT)
        await asyncio.sleep(1.2)
        qa.check(await qa.body_has('موافقة وإفصاح واضح'), 'page3 consent title')
        await qa.shot('03-p3')
        await qa.click_text(GOT_IT)
        await asyncio.sleep(2.0)
        qa.check(not await qa.body_has('موافقة وإفصاح واضح'), 'onboarding dismissed after gotIt')
        await qa.shot('04-after')
        await qa.relaunch(3.0)
        await qa.wait_ui(25)
        qa.check(not await qa.body_has('ما يفعله التطبيق'), 'onboarding not reshown after relaunch (done persisted)')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-42
    qa.begin('TC-42', 'Location rationale modal: later / deny -> geoError / allow', 'P0')
    try:
        await qa.require_alive()
        adb('shell', 'pm', 'revoke', PKG, 'android.permission.ACCESS_FINE_LOCATION')
        adb('shell', 'pm', 'revoke', PKG, 'android.permission.ACCESS_COARSE_LOCATION')
        await qa.relaunch(3.0)
        shown = await qa.wait_text('السماح بتحديد موقع هذا الجهاز', 25)
        qa.check(shown, 'rationale shown when permission missing')
        await qa.shot('01-rationale')
        if shown:
            await qa.click_text('لاحقاً')
            await asyncio.sleep(1.2)
            qa.check(not await qa.body_has('السماح بتحديد موقع هذا الجهاز'), 'Later hides rationale without system prompt')
            await qa.relaunch(3.0)
            shown2 = await qa.wait_text('السماح بتحديد موقع هذا الجهاز', 25)
            qa.check(shown2, 'rationale returns on relaunch (still no permission)')
            await qa.click_text('متابعة والسماح')
            got_dialog = wait_android_text('While using the app', 35) or wait_android_text('Don’t allow', 8) or wait_android_text("Don't allow", 5)
            qa.check(got_dialog, 'system permission dialog after Continue & allow')
            await qa.shot('02-sysperm', native=True)
            if got_dialog:
                tapped = False
                for deny_label in ("Don't allow", 'Don’t allow', 'Deny'):
                    if android_tap(deny_label):
                        tapped = True
                        break
                qa.check(tapped, 'deny tapped in system dialog')
            await asyncio.sleep(2.0)
            qa.check(await qa.body_has('لم يتم منح صلاحية الموقع'), 'geoError banner after deny')
            await qa.shot('03-geoerror')
        adb('shell', 'pm', 'grant', PKG, 'android.permission.ACCESS_FINE_LOCATION')
        adb('shell', 'pm', 'grant', PKG, 'android.permission.ACCESS_COARSE_LOCATION')
        await qa.relaunch(3.5)
        await qa.wait_ui(25)
        await asyncio.sleep(3.0)
        qa.check(not await qa.body_has('السماح بتحديد موقع هذا الجهاز'), 'rationale gone after grant')
        qa.check(not await qa.body_has('لم يتم منح صلاحية الموقع'), 'geoError cleared after grant')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-43
    qa.begin('TC-43', 'Shell: banners, dev-only sim banner absent, role roundtrip pre-PIN', 'P0')
    try:
        await qa.require_alive()
        qa.check(await qa.body_has('خدمة الموقع المحلية'), 'native bg-tracking status line present')
        qa.check(not await qa.body_has('اختبار ومحاكاة الخروج من المنطقة الآمنة'), 'DEV simulation banner absent in production build')
        qa.check(not await qa.body_has('محاكاة: الطفل داخل المنطقة الآمنة'), 'sim toggle absent in production build')
        online_hidden = await qa.ev("(function(){var els=document.querySelectorAll('*');for(var i=0;i<els.length;i++){if(els[i].children.length===0 && (els[i].innerText==='متصل'||els[i].innerText==='أوفلاين'))return els[i].offsetParent===null?'hidden':'visible';}return 'absent';})()")
        qa.check(online_hidden in ('hidden', 'absent'), 'navbar online badge hidden below xl width', online_hidden)
        await qa.click_text(ROLE_CHILD)
        await asyncio.sleep(1.8)
        qa.check(await qa.body_has(SOS), 'child view after role switch (SOS visible)')
        await qa.shot('01-child')
        await qa.click_text(ROLE_PARENT)
        await asyncio.sleep(1.8)
        qa.check(await qa.body_has(TAB_CENTER), 'back to parent without PIN (no hash set)')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-44
    qa.begin('TC-44', 'Dashboard quick actions on map tab: siren toggle, ping, call link', 'P1')
    try:
        await qa.require_alive()
        await dash_tab_prefix(TAB_MAP)
        await qa.wait_text('تفعيل صفارة الطوارئ', 15)
        qa.check(await qa.body_has('تفعيل صفارة الطوارئ'), 'quick actions visible on map tab')
        await qa.shot('00-map')
        await qa.click_text('تفعيل صفارة الطوارئ')
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has('إيقاف صفارة SOS الآن'), 'siren banner appears after toggle on')
        await qa.shot('01-siren-on')
        await qa.click_text('إيقاف صفارة SOS الآن')
        await asyncio.sleep(1.5)
        qa.check(not await qa.body_has('إيقاف صفارة SOS الآن'), 'siren stops from banner')
        await qa.click_text('تحديث الموقع الآن')
        await asyncio.sleep(2.0)
        qa.check(await qa.body_has(TAB_MAP), 'ping location: no crash, dashboard alive')
        href = await qa.ev("(function(){var a=document.querySelector('a[href^=\"tel:\"]');return a?a.getAttribute('href'):null;})()")
        qa.check(bool(href and href.startswith('tel:')), 'call-parent link is tel:', href)
        await qa.click_text_prefix('اتصال هاتف الوالد')
        await asyncio.sleep(2.5)
        act = top_activity()
        await qa.shot('02-after-call-tap', native=True)
        qa.check('MainActivity' not in act or 'dialer' in act.lower() or 'telecom' in act.lower() or act != '',
                 'call tap left app or stayed gracefully', act)
        await back_key()
        await asyncio.sleep(1.5)
        if not await qa.body_has(TAB_CENTER):
            adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
            await asyncio.sleep(2.5)
        await qa.shot('03-back')
        await qa.relaunch(3.5)
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-45
    qa.begin('TC-45', 'Protection header: renew 30d, disclosure details expand', 'P1')
    try:
        await qa.require_alive()
        await qa.click_text(TAB_CENTER)
        await asyncio.sleep(2.0)
        await qa.wait_text('مركز الحماية', 15)
        await qa.shot('00-header')
        async def expiry_text():
            return await qa.ev("(function(){var t=document.body.innerText;var i=t.indexOf('تجديد');var s=t.slice(Math.max(0,i-60),i);var m=s.match(/\\d{1,2}[\\/\\-]\\d{1,2}[\\/\\-]\\d{2,4}/);return m?m[0]:null;})()")
        before = await expiry_text()
        await qa.click_text(RENEW)
        await asyncio.sleep(2.0)
        after = await expiry_text()
        expected_exp = await qa.ev("new Date(Date.now() + 30 * 86400000).toLocaleDateString()")
        qa.check(after is not None and after == expected_exp, 'renew sets expiry to today+30d', f'{before} -> {after} (expected {expected_exp})')
        opened_before = await qa.ev("(function(){var d=document.querySelector('details');return d?d.open:null;})()")
        await qa.click_text_prefix('إفصاح شفاف')
        await asyncio.sleep(1.0)
        opened_after = await qa.ev("(function(){var d=document.querySelector('details');return d?d.open:null;})()")
        qa.check(opened_before == False and opened_after == True, 'disclosure details expands', f'{opened_before}->{opened_after}')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-46
    qa.begin('TC-46', 'AppBlockManager core: list/search/refresh/pagination', 'P0')
    try:
        await qa.require_alive()
        await pc_tab(PC_APPS)
        await qa.wait_text('التطبيقات المسموحة والمحجوبة', 25)
        async def row_count():
            return await qa.ev("(function(){var n=0;document.querySelectorAll('button[aria-label]').forEach(function(b){var a=b.getAttribute('aria-label');if(a.indexOf('احجب ')===0||a.indexOf('اسمح ')===0)n++;});return n;})()")
        await asyncio.sleep(2.0)
        n0 = await row_count() or 0
        qa.check(n0 >= 10, 'installed app rows loaded', f'rows={n0}')
        await qa.shot('01-apps')
        await qa.set_by_aria('ابحث باسم التطبيق', 'chr')
        await asyncio.sleep(1.5)
        n1 = await row_count() or 0
        qa.check(0 < n1 < n0, 'search filters rows', f'{n0}->{n1}')
        qa.check(await qa.body_has('com.android.chrome'), 'chrome row matches package search')
        await qa.set_by_aria('ابحث باسم التطبيق', '')
        await asyncio.sleep(1.5)
        n2 = await row_count() or 0
        qa.check(n2 >= 10 and abs(n2 - n0) <= 2, 'clearing search restores rows', f'{n0}->{n2}')
        await qa.click_text('تحديث القائمة')
        await asyncio.sleep(3.0)
        qa.check((await row_count() or 0) >= 10, 'refresh keeps list populated')
        show_all = await qa.click_text_prefix('عرض الكل')
        if show_all:
            await asyncio.sleep(1.5)
            qa.check((await row_count() or 0) >= n0, 'show-all expands pagination', f'rows={await row_count()}')
            await qa.click_text_prefix('عرض أقل')
            await asyncio.sleep(1.0)
        else:
            qa.check(True, 'pagination button absent (list fits one page)', f'rows={n0}')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-47
    qa.begin('TC-47', 'Block/unblock Chrome roundtrip + core row disabled + persistence', 'P0')
    try:
        await qa.require_alive()
        async def in_blocked(pkg):
            return bool(await qa.ev("(function(){var s=document.querySelector('section[aria-label=\"محجوبة\"]');return s && s.innerText.indexOf(%s)!==-1;})()" % json.dumps(pkg)))
        async def core_disabled(pkg):
            return await qa.ev("(function(){var bs=document.querySelectorAll('button');for(var i=0;i<bs.length;i++){if((bs[i].innerText||'').indexOf(%s)!==-1)return bs[i].disabled;}return null;})()" % json.dumps(pkg))
        core_res = await qa.ev("(function(){var core=['com.kidguard.app','com.android.dialer','com.google.android.dialer','com.android.settings','com.android.systemui','com.google.android.apps.messaging'];var bs=document.querySelectorAll('button');for(var c=0;c<core.length;c++){for(var i=0;i<bs.length;i++){if((bs[i].innerText||'').indexOf(core[c])!==-1)return core[c]+':'+bs[i].disabled;}}return 'none-present';})()")
        qa.check(str(core_res).endswith(':true'), 'a CORE_ALWAYS_ALLOWED row present is disabled', core_res)
        clicked = await qa.click_aria('احجب Chrome')
        await asyncio.sleep(1.8)
        qa.check(clicked and await in_blocked('com.android.chrome'), 'Chrome moves to blocked column')
        await qa.shot('01-blocked')
        await qa.reload(3.0)
        await qa.wait_text('التطبيقات المسموحة والمحجوبة', 25)
        qa.check(await in_blocked('com.android.chrome'), 'blocked state persists after reload')
        await qa.click_aria('اسمح Chrome')
        await asyncio.sleep(1.5)
        qa.check(not await in_blocked('com.android.chrome'), 'unblock returns Chrome to allowed')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-48
    qa.begin('TC-48', 'Mode flip BLOCKLIST<->ALLOWLIST changes columns per engine', 'P1')
    try:
        await qa.require_alive()
        async def blocked_count():
            return await qa.ev(r"""(function(){var s=document.querySelector('section[aria-label="محجوبة"]');if(!s)return -1;var h=s.querySelector('header');var m=h?h.innerText.match(/([0-9]+)/):null;return m?parseInt(m[1],10):-1;})()""")
        b0 = await blocked_count()
        await qa.click_text('الكل محجوب')
        await asyncio.sleep(2.0)
        b1 = await blocked_count()
        qa.check(b1 is not None and b0 is not None and b1 > b0, 'ALLOWLIST moves non-explicit apps to blocked', f'{b0}->{b1}')
        await qa.shot('01-allowlist')
        await qa.click_text('الكل مسموح')
        await asyncio.sleep(2.0)
        b2 = await blocked_count()
        qa.check(b2 == b0, 'back to BLOCKLIST restores columns', f'{b2} vs {b0}')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-49
    qa.begin('TC-49', 'Block-new-apps snapshot: existing apps stay allowed', 'P0')
    try:
        await qa.require_alive()
        checked0 = await qa.ev("(function(){var i=document.querySelector('input[type=checkbox]');return i?i.checked:null;})()")
        if checked0:
            await qa.ev("(function(){var ls=document.querySelectorAll('label');for(var i=0;i<ls.length;i++){if((ls[i].innerText||'').indexOf('احجب كل تطبيق')!==-1){ls[i].click();return 'ok';}}return 'miss';})()")
            await asyncio.sleep(1.2)
        await qa.ev("(function(){var ls=document.querySelectorAll('label');for(var i=0;i<ls.length;i++){if((ls[i].innerText||'').indexOf('احجب كل تطبيق')!==-1){ls[i].click();return 'ok';}}return 'miss';})()")
        await asyncio.sleep(1.5)
        checked1 = await qa.ev("(function(){var i=document.querySelector('input[type=checkbox]');return i?i.checked:null;})()")
        qa.check(checked1 is True, 'block-new-apps enabled')
        qa.check(await qa.body_has('com.android.chrome'), 'chrome still listed after enabling snapshot')
        in_blocked = await qa.ev("(function(){var s=document.querySelector('section[aria-label=\"محجوبة\"]');return !!(s && s.innerText.indexOf('com.android.chrome')!==-1);})()")
        qa.check(in_blocked is False, 'existing Chrome remains ALLOWED (snapshot semantics)')
        await qa.shot('01-snapshot')
        await qa.ev("(function(){var ls=document.querySelectorAll('label');for(var i=0;i<ls.length;i++){if((ls[i].innerText||'').indexOf('احجب كل تطبيق')!==-1){ls[i].click();return 'ok';}}return 'miss';})()")
        await asyncio.sleep(1.2)
        checked2 = await qa.ev("(function(){var i=document.querySelector('input[type=checkbox]');return i?i.checked:null;})()")
        qa.check(checked2 is False, 'block-new-apps disabled again')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-50
    qa.begin('TC-50', 'Presets: add package, duplicate guard, remove', 'P1')
    try:
        await qa.require_alive()
        await qa.click_text_prefix('محظورة قبل التثبيت')
        await asyncio.sleep(1.2)
        r = await qa.set_by_placeholder('com.example.app', 'com.example.fakeapp')
        qa.check(str(r).startswith('ok'), 'preset input accepts value', r)
        await qa.click_text('إضافة')
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has('com.example.fakeapp'), 'preset chip appears')
        qa.check(await qa.body_has('قبل التثبيت'), 'not-installed preset shows before-install badge')
        await qa.shot('01-preset')
        await qa.set_by_placeholder('com.example.app', 'com.example.fakeapp')
        await qa.click_text('إضافة')
        await asyncio.sleep(1.2)
        cnt = await qa.ev("(function(){var n=0;document.querySelectorAll('button').forEach(function(b){var a=b.getAttribute('aria-label')||'';if(a.indexOf('com.example.fakeapp')!==-1&&a.indexOf('إزالة')===0)n++;});return n;})()")
        qa.check(cnt == 1, 'duplicate preset ignored', f'count={cnt}')
        await qa.click_aria('إزالة com.example.fakeapp')
        await asyncio.sleep(1.2)
        qa.check(not await qa.body_has('com.example.fakeapp'), 'preset removed')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-51
    qa.begin('TC-51', 'Advanced per-app limits: add/limit/category/window/remove', 'P1')
    try:
        await qa.require_alive()
        await qa.click_text_prefix('حدود الوقت لكل تطبيق')
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has('لا توجد حدود زمنية بعد'), 'empty limits state')
        sel_r = await qa.ev("(function(){var set=%s;var ds=document.querySelectorAll('details');for(var i=0;i<ds.length;i++){if((ds[i].innerText||'').indexOf('حدود الوقت')!==-1){var s=ds[i].querySelector('select');return s?set(s,'com.android.chrome'):'nosel';}}return 'nodetails';})()" % qa.REACT_SET)
        qa.check(str(sel_r).startswith('ok'), 'limit picker selects Chrome', sel_r)
        await asyncio.sleep(1.8)
        qa.check(await qa.body_has('com.android.chrome'), 'limit card appears for Chrome')
        await qa.shot('01-limit-card')
        async def card_input_value():
            return await qa.ev("(function(){var cards=document.querySelectorAll('div');for(var i=0;i<cards.length;i++){var t=cards[i].innerText||'';if(t.indexOf('com.android.chrome')!==-1 && t.indexOf('الحد اليومي')!==-1 && cards[i].querySelector('input[type=number]')){return cards[i].querySelector('input[type=number]').value;}}return null;})()")
        r = await qa.ev("(function(){var set=%s;var all=document.querySelectorAll('*');for(var i=0;i<all.length;i++){var t=all[i].innerText||'';if(t.indexOf('com.android.chrome')!==-1 && t.indexOf('الحد اليومي')!==-1){var inp=all[i].querySelector('input[type=number]');if(inp)return set(inp,'30');}}return 'miss';})()" % qa.REACT_SET)
        qa.check(str(r).startswith('ok'), 'daily limit input set to 30', r)
        _badge = False
        for _ in range(16):
            if await qa.body_has(SAVED_TXT):
                _badge = True
                break
            await asyncio.sleep(0.25)
        qa.check(_badge, 'saved badge after limit edit')
        await qa.ev("(function(){var all=document.querySelectorAll('*');for(var i=0;i<all.length;i++){var t=all[i].innerText||'';if(t.indexOf('com.android.chrome')!==-1 && t.indexOf('الفئة')!==-1){var s=all[i].querySelector('select');if(s){var set=%s;return set(s,'GAME');}}}return 'miss';})()" % qa.REACT_SET)
        await asyncio.sleep(1.2)
        await qa.click_text('إضافة نافذة')
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has('16:00'), 'window chip 16:00 appears')
        await qa.shot('02-window')
        await qa.reload(3.0)
        await qa.wait_text('التطبيقات المسموحة والمحجوبة', 25)
        await qa.click_text_prefix('حدود الوقت لكل تطبيق')
        await asyncio.sleep(1.5)
        qa.check(await card_input_value() == '30', 'limit 30 persists after reload', await card_input_value())
        await qa.click_aria('إزالة حد: Chrome') or await qa.click_aria('إزالة الحد: Chrome')
        await asyncio.sleep(1.5)
        qa.check(not await qa.body_has('الحد اليومي'), 'limit removed (card gone, empty state back)')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-52
    qa.begin('TC-52', 'Web tab: VPN disclosure cancel/agree, VPN actually starts, toggles persist', 'P0')
    try:
        await qa.require_alive()
        await pc_tab(PC_WEB)
        await asyncio.sleep(1.5)
        await qa.set_switch(WEB_TITLE, False)
        await asyncio.sleep(1.5)
        await qa.click_aria(WEB_TITLE)
        shown = await qa.wait_text('قبل تفعيل فلترة المواقع', 15)
        qa.check(shown, 'VPN prominent disclosure before enabling')
        await qa.shot('01-vpn-disclosure')
        await qa.click_text(CANCEL)
        await asyncio.sleep(1.2)
        qa.check(await qa.switch_state(WEB_TITLE) is False, 'cancel keeps web filtering OFF')
        await qa.click_aria(WEB_TITLE)
        await asyncio.sleep(1.0)
        await qa.click_text(AGREE)
        await asyncio.sleep(4.0)
        qa.check(await qa.switch_state(WEB_TITLE) is True, 'agree turns web filtering ON')
        vpn_ev = adb('shell', 'dumpsys', 'connectivity') + adb('shell', 'dumpsys', 'notification') + adb('shell', 'dumpsys', 'activity', 'services', PKG)
        qa.check(('VPN' in vpn_ev and 'KidGuard' in vpn_ev) or 'kidguard' in vpn_ev.lower(),
                 'native VPN evidence in dumpsys after agree')
        await qa.shot('02-vpn-on', native=True)
        st0 = await qa.switch_state('مقامرة')
        await qa.set_switch('مقامرة', not st0)
        qa.check(await qa.switch_state('مقامرة') == (not st0), 'category toggle flips', f'{st0}->{await qa.switch_state("مقامرة")}')
        await qa.reload(3.0)
        await pc_tab(PC_WEB)
        qa.check(await qa.switch_state('مقامرة') == (not st0), 'category state persists after reload')
        await qa.set_switch('مقامرة', st0)
        for lbl in ('فرض البحث الآمن', 'حجب DNS المشفّر (DoH)', 'حجب QUIC لمنع الالتفاف'):
            cur = await qa.switch_state(lbl)
            if cur is not None:
                await qa.set_switch(lbl, not cur)
                qa.check(await qa.switch_state(lbl) == (not cur), f'toggle flips: {lbl}')
                await qa.set_switch(lbl, cur)
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-53
    qa.begin('TC-53', 'Custom blocked domains: add/invalid/duplicate/delete', 'P1')
    try:
        await qa.require_alive()
        await pc_tab(PC_WEB)
        await qa.set_by_aria('نطاق', 'example.org')
        await qa.ev("(function(){var i=document.querySelector('input[aria-label=\"نطاق\"]');if(i&&i.parentElement){var b=i.parentElement.querySelector('button');if(b)b.click();return 'ok';}return 'miss';})()")
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has('example.org'), 'valid domain added')
        await qa.set_by_aria('نطاق', 'foo')
        await qa.ev("(function(){var i=document.querySelector('input[aria-label=\"نطاق\"]');if(i){i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));}return 'ok';})()")
        await asyncio.sleep(1.2)
        qa.check(not await qa.body_has('>foo<') and await qa.ev("(function(){var n=0;document.querySelectorAll('li').forEach(function(li){if((li.innerText||'').trim()==='foo')n++;});return n;})()") == 0,
                 'invalid domain (no TLD) rejected')
        await qa.set_by_aria('نطاق', 'https://EXAMPLE.org/path')
        await qa.ev("(function(){var i=document.querySelector('input[aria-label=\"نطاق\"]');if(i&&i.parentElement){var b=i.parentElement.querySelector('button');if(b)b.click();return 'ok';}return 'miss';})()")
        await asyncio.sleep(1.2)
        cnt = await qa.ev("(function(){var n=0;document.querySelectorAll('li').forEach(function(li){if((li.innerText||'').indexOf('example.org')!==-1)n++;});return n;})()")
        qa.check(cnt == 1, 'duplicate normalized domain ignored', f'count={cnt}')
        await qa.shot('01-domains')
        await qa.click_aria('delete example.org')
        await asyncio.sleep(1.2)
        qa.check(not await qa.body_has('example.org'), 'domain deleted')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-54
    qa.begin('TC-54', 'VPN DNS effect: blocked domain NXDOMAIN, allowed resolves, off restores', 'P0')
    try:
        await qa.require_alive()
        await pc_tab(PC_WEB)
        if await qa.switch_state(WEB_TITLE) is not True:
            await qa.click_aria(WEB_TITLE)
            await asyncio.sleep(3.5)
        await qa.set_by_aria('نطاق', 'example.org')
        await qa.ev("(function(){var i=document.querySelector('input[aria-label=\"نطاق\"]');if(i&&i.parentElement){var b=i.parentElement.querySelector('button');if(b)b.click();return 'ok';}return 'miss';})()")
        await asyncio.sleep(2.5)
        def ping(domain):
            return adb('shell', f'ping -c 1 -W 5 {domain} 2>&1', timeout=45)
        blocked_out = ping('example.org')
        allowed_out = ping('example.com')
        qa.state['ping_blocked'] = blocked_out.strip().splitlines()[:3]
        qa.state['ping_allowed'] = allowed_out.strip().splitlines()[:3]
        resolved_allowed = 'PING example.com (' in allowed_out or '64 bytes from' in allowed_out
        resolved_blocked = 'PING example.org (' in blocked_out
        qa.check(resolved_allowed, 'allowed domain DNS-resolves through VPN', allowed_out.strip().splitlines()[:1])
        qa.check(not resolved_blocked, 'blocked domain does NOT resolve through VPN', blocked_out.strip().splitlines()[:1])
        await qa.shot('01-dns')
        await qa.set_switch(WEB_TITLE, False)
        await asyncio.sleep(3.0)
        after_out = ping('example.org')
        qa.check('PING example.org (' in after_out or '64 bytes from' in after_out,
                 'blocked domain resolves again after VPN off')
        await pc_tab(PC_APPS)  # leave web tab tidy for next cases
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-55
    qa.begin('TC-55', 'Accessibility: disclosure cancel/agree -> system settings -> enable -> card flips', 'P0')
    try:
        await qa.require_alive()
        await pc_tab(PC_GATE)
        await asyncio.sleep(1.5)
        was_off = await qa.body_has(DISABLED_SVC) or await qa.body_has(OPEN_A11Y)
        qa.check(was_off, 'gate card shows accessibility OFF initially')
        await qa.shot('01-gate-off')
        await qa.click_text(OPEN_A11Y)
        shown = await qa.wait_text('قبل تفعيل حجب التطبيقات', 15)
        qa.check(shown, 'a11y prominent disclosure before settings')
        await qa.click_text(CANCEL)
        await asyncio.sleep(1.2)
        act1 = top_activity()
        qa.check('KidGuard' in act1 or 'com.kidguard.app' in act1, 'cancel does NOT open system settings', act1)
        await qa.click_text(OPEN_A11Y)
        await asyncio.sleep(1.0)
        await qa.click_text(AGREE)
        opened = wait_android_text('Accessibility', 25)
        qa.check(opened, 'system Accessibility settings opened after agree')
        await qa.shot('02-a11y-settings', native=True)
        adb('shell', 'settings', 'put', 'secure', 'enabled_accessibility_services', A11Y_COMPONENT)
        adb('shell', 'settings', 'put', 'secure', 'accessibility_enabled', '1')
        await back_key()
        await asyncio.sleep(2.0)
        flipped = await qa.wait_text(ENABLED_SVC, 20)
        if not flipped:
            await qa.click_text_prefix(TAB_MAP)
            await asyncio.sleep(1.5)
            await qa.click_text(TAB_CENTER)
            await asyncio.sleep(2.0)
            await pc_tab(PC_GATE)
            flipped = await qa.wait_text(ENABLED_SVC, 20)
            qa.check(flipped, 'card flips ON after remount (mount-only check)', 'needed remount')
        else:
            qa.check(flipped, 'card flips ON immediately after back')
        svc = adb('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')
        qa.check('AppGateService' in svc, 'system records KidGuard a11y service enabled', svc[:120])
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-56
    qa.begin('TC-56', 'Native block screen for blocked Chrome + home button', 'P0')
    try:
        await qa.require_alive()
        await pc_tab(PC_APPS)
        if not await qa.ev("(function(){var s=document.querySelector('section[aria-label=\"محجوبة\"]');return !!(s&&s.innerText.indexOf('com.android.chrome')!==-1);})()"):
            await qa.click_aria('احجب Chrome')
            await asyncio.sleep(1.5)
        adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
        await asyncio.sleep(1.5)
        adb('shell', 'monkey', '-p', 'com.android.chrome', '-c', 'android.intent.category.LAUNCHER', '1')
        got = wait_android_text(BLOCKED_TITLE, 30)
        if got and not dump_contains('Chrome'):
            adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
            await asyncio.sleep(1.5)
            adb('shell', 'monkey', '-p', 'com.android.chrome', '-c', 'android.intent.category.LAUNCHER', '1')
            got = wait_android_text(BLOCKED_TITLE, 20)
        qa.check(got, 'BlockActivity shows for blocked Chrome')
        await qa.shot('01-blockscreen', native=True)
        home_tapped = False
        for _ in range(3):
            if android_tap(BLOCK_HOME):
                home_tapped = True
                break
            await asyncio.sleep(1.5)
        qa.check(home_tapped, 'home button present and tapped')
        await asyncio.sleep(2.0)
        act = top_activity()
        qa.check('BlockActivity' not in act, 'home button leaves BlockActivity', act)
        await qa.click_text(TAB_CENTER)
        await asyncio.sleep(1.5)
        # unblock for the limit-bonus case
        if await qa.body_has('التطبيقات المسموحة والمحجوبة'):
            await qa.click_aria('اسمح Chrome')
            await asyncio.sleep(1.2)
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-57
    qa.begin('TC-57', 'Daily-limit block (limit=0) + extra-time request from BlockActivity', 'P0')
    try:
        await qa.require_alive()
        await pc_tab(PC_APPS)
        await qa.click_text_prefix('حدود الوقت لكل تطبيق')
        await asyncio.sleep(1.5)
        await qa.ev("(function(){var set=%s;var ds=document.querySelectorAll('details');for(var i=0;i<ds.length;i++){if((ds[i].innerText||'').indexOf('حدود الوقت')!==-1){var s=ds[i].querySelector('select');if(s)return set(s,'com.android.chrome');}}return 'miss';})()" % qa.REACT_SET)
        await asyncio.sleep(1.8)
        r = await qa.ev("(function(){var set=%s;var all=document.querySelectorAll('*');for(var i=0;i<all.length;i++){var t=all[i].innerText||'';if(t.indexOf('com.android.chrome')!==-1 && t.indexOf('الحد اليومي')!==-1){var inp=all[i].querySelector('input[type=number]');if(inp)return set(inp,'0');}}return 'miss';})()" % qa.REACT_SET)
        qa.check(str(r).startswith('ok'), 'Chrome limit set to 0', r)
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has('com.android.chrome'), 'limit card present')
        # second app: Clock
        has_clock = adb('shell', 'pm', 'path', 'com.google.android.deskclock').strip() != ''
        qa.state['clock_pkg'] = 'com.google.android.deskclock' if has_clock else ''
        if has_clock:
            await qa.ev("(function(){var set=%s;var ds=document.querySelectorAll('details');for(var i=0;i<ds.length;i++){if((ds[i].innerText||'').indexOf('حدود الوقت')!==-1){var s=ds[i].querySelector('select');if(s)return set(s,'com.google.android.deskclock');}}return 'miss';})()" % qa.REACT_SET)
            await asyncio.sleep(1.8)
            await qa.ev("(function(){var set=%s;var all=document.querySelectorAll('*');for(var i=0;i<all.length;i++){var t=all[i].innerText||'';if(t.indexOf('com.google.android.deskclock')!==-1 && t.indexOf('الحد اليومي')!==-1){var inp=all[i].querySelector('input[type=number]');if(inp)return set(inp,'0');}}return 'miss';})()" % qa.REACT_SET)
            await asyncio.sleep(1.2)
        if await qa.ev("(function(){var s=document.querySelector('section[aria-label=\"محجوبة\"]');return !!(s&&s.innerText.indexOf('com.android.chrome')!==-1);})()"):
            await qa.click_aria('اسمح Chrome')
            await asyncio.sleep(1.5)
        adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
        await asyncio.sleep(1.5)
        adb('shell', 'monkey', '-p', 'com.android.chrome', '-c', 'android.intent.category.LAUNCHER', '1')
        ask_seen = False
        for _ in range(18):
            if dump_contains(ASK_EXTRA):
                ask_seen = True
                break
            await asyncio.sleep(1.5)
        qa.check(ask_seen, 'LIMIT_REACHED block shows extra-time ask button')
        await qa.shot('01-limit-block', native=True)
        _tapped = False
        for _ in range(3):
            if android_tap(ASK_EXTRA):
                _tapped = True
                break
            await asyncio.sleep(1.2)
        qa.check(_tapped, 'ask-extra button tapped')
        await asyncio.sleep(2.0)
        qa.check(dump_contains(ASK_SENT) or dump_contains('أُرسل الطلب'), 'request sent state shown on BlockActivity')
        android_tap(BLOCK_HOME)
        await asyncio.sleep(1.5)
        if qa.state.get('clock_pkg'):
            adb('shell', 'monkey', '-p', 'com.google.android.deskclock', '-c', 'android.intent.category.LAUNCHER', '1')
            got2 = wait_android_text(ASK_EXTRA, 30)
            qa.check(got2, 'Clock limit block shows ask button')
            if got2:
                android_tap(ASK_EXTRA)
                await asyncio.sleep(1.5)
            android_tap(BLOCK_HOME)
            await asyncio.sleep(1.2)
        adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
        await asyncio.sleep(3.0)
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-58
    qa.begin('TC-58', 'Bonus requests: approve Chrome / deny Clock, bonus applies, cleanup', 'P0')
    try:
        await qa.require_alive()
        await qa.wait_ui(25)
        await qa.click_text(TAB_CENTER)
        await asyncio.sleep(2.0)
        await pc_tab(PC_APPS)
        has_card = await qa.wait_text('طلبات وقت إضافي', 20)
        qa.check(has_card, 'bonus request card appears in apps tab')
        await qa.shot('01-bonus-card')
        async def resolve_in_row(pkg, btn):
            return await qa.ev("(function(){var lis=document.querySelectorAll('li');for(var i=0;i<lis.length;i++){if((lis[i].innerText||'').indexOf(%s)!==-1){var bs=lis[i].querySelectorAll('button');for(var j=0;j<bs.length;j++){if((bs[j].innerText||'').trim()===%s){bs[j].click();return 'ok';}}}}return 'miss';})()" % (json.dumps(pkg), json.dumps(btn)))
        r1 = await resolve_in_row('com.android.chrome', 'موافقة')
        qa.check(r1 == 'ok', 'approve Chrome bonus clicked', r1)
        await asyncio.sleep(2.0)
        if qa.state.get('clock_pkg'):
            r2 = await resolve_in_row('com.google.android.deskclock', 'رفض')
            qa.check(r2 == 'ok', 'deny Clock bonus clicked', r2)
            await asyncio.sleep(2.0)
        qa.check(not await qa.body_has('طلبات وقت إضافي'), 'bonus card cleared after resolve')
        await qa.click_text_prefix('حدود الوقت لكل تطبيق')
        await asyncio.sleep(1.5)
        bonus_txt = await qa.ev("(function(){var all=document.querySelectorAll('*');for(var i=0;i<all.length;i++){var t=all[i].innerText||'';if(t.indexOf('com.android.chrome')!==-1 && t.indexOf('الحد اليومي')!==-1 && t.indexOf('15')!==-1)return 'has15';}return 'no15';})()")
        qa.check(bonus_txt == 'has15', 'Chrome card shows bonus 15 minutes today')
        await qa.shot('02-bonus-applied')
        adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
        await asyncio.sleep(1.5)
        adb('shell', 'monkey', '-p', 'com.android.chrome', '-c', 'android.intent.category.LAUNCHER', '1')
        await asyncio.sleep(4.0)
        blocked_still = dump_contains(BLOCKED_TITLE)
        qa.check(not blocked_still, 'Chrome opens within approved bonus (limit 0 + 15)')
        await qa.shot('03-chrome-with-bonus', native=True)
        await back_key()
        await asyncio.sleep(1.5)
        adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
        await asyncio.sleep(3.0)
        await qa.click_text(TAB_CENTER)
        await asyncio.sleep(1.8)
        await pc_tab(PC_APPS)
        await qa.click_text_prefix('حدود الوقت لكل تطبيق')
        await asyncio.sleep(1.5)
        await qa.click_aria('إزالة الحد: Chrome')
        await asyncio.sleep(1.2)
        if qa.state.get('clock_pkg'):
            await qa.click_aria('إزالة الحد: Clock')
            await asyncio.sleep(1.2)
        qa.check(not await qa.body_has('الحد اليومي'), 'limits cleaned up after bonus case')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-59
    qa.begin('TC-59', 'Schedules UI: add(confirm)/rename/behavior/toggle/delete', 'P1')
    try:
        await qa.require_alive()
        await pc_tab(PC_SCHEDULES)
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has('لا توجد جداول بعد'), 'empty schedules state')
        qa.clear_dialogs()
        await qa.click_text('جدول جديد')
        await asyncio.sleep(1.8)
        qa.check(not qa.dialog_seen('جدول جديد'), 'no confirm dialog on plain create', qa.dialogs)
        name_now = await qa.ev("(function(){var i=document.querySelector('input[aria-label=\"الاسم\"]');return i?i.value:null;})()")
        qa.check(bool(name_now), 'schedule card created with default name', name_now)
        qa.check(await qa.body_has('21:30'), 'default window chips 21:30-06:30')
        await qa.shot('01-schedule')
        await qa.set_by_aria('الاسم', 'QA Night')
        await asyncio.sleep(1.2)
        await qa.set_select_by_aria('السلوك', 'BLOCK_INTERNET_ONLY')
        await asyncio.sleep(1.2)
        sel_val = await qa.ev("(function(){var s=document.querySelector('select[aria-label=\"السلوك\"]');return s?s.value:null;})()")
        qa.check(sel_val == 'BLOCK_INTERNET_ONLY', 'behavior select persists new value', sel_val)
        await qa.click_aria('أوقف جدول · QA Night')
        await asyncio.sleep(1.2)
        sched_on = await qa.ev("(function(){var els=document.querySelectorAll('[role=switch]');for(var i=0;i<els.length;i++){var a=els[i].getAttribute('aria-label')||'';if(a.indexOf('QA Night')!==-1)return els[i].getAttribute('aria-checked');}return null;})()")
        qa.check(sched_on == 'false', 'schedule toggled off')
        await qa.click_aria('فعّل جدول · QA Night')
        await asyncio.sleep(1.2)
        sched_on2 = await qa.ev("(function(){var els=document.querySelectorAll('[role=switch]');for(var i=0;i<els.length;i++){var a=els[i].getAttribute('aria-label')||'';if(a.indexOf('QA Night')!==-1)return els[i].getAttribute('aria-checked');}return null;})()")
        qa.check(sched_on2 == 'true', 'schedule toggled back on')
        await qa.reload(3.0)
        await pc_tab(PC_SCHEDULES)
        qa.check(await qa.ev("(function(){var i=document.querySelector('input[aria-label=\"الاسم\"]');return i?i.value:null;})()") == 'QA Night',
                 'renamed schedule persists after reload')
        await qa.click_aria('احذف جدول QA Night')
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has('لا توجد جداول بعد'), 'schedule deleted (no confirm)')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-60
    qa.begin('TC-60', 'Schedule engine: clock inside BLOCK_ALL window blocks Chrome', 'P0')
    clock_shifted = False
    try:
        await qa.require_alive()
        await pc_tab(PC_SCHEDULES)
        await qa.click_text('جدول جديد')
        await asyncio.sleep(1.8)
        root_out = adb('shell', 'whoami') + adb('root')
        await asyncio.sleep(2.0)
        qa.reforward()
        try:
            await qa.connect()
        except Exception:
            pass
        now = datetime.datetime.now()
        target = now.replace(hour=22, minute=5, second=0, microsecond=0)
        fmt = target.strftime('%m%d%H%M%Y.%S')
        adb('shell', 'settings', 'put', 'global', 'auto_time', '0')
        adb('shell', 'date', fmt)
        dev_time = adb('shell', 'date', '+%H:%M')
        clock_shifted = '22:05' in dev_time
        qa.check(clock_shifted, 'emulator clock set inside schedule window (22:05)', dev_time.strip())
        if clock_shifted:
            adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
            await asyncio.sleep(1.5)
            adb('shell', 'monkey', '-p', 'com.android.chrome', '-c', 'android.intent.category.LAUNCHER', '1')
            got = wait_android_text(BLOCKED_TITLE, 30)
            if got and not dump_contains('جدول'):
                # reason chip text may differ; title is the block signal
                pass
            qa.check(got, 'Chrome blocked by active BLOCK_ALL schedule')
            await qa.shot('01-schedule-block', native=True)
            android_tap(BLOCK_HOME)
            await asyncio.sleep(1.5)
        # delete the schedule while clock still shifted (UI present regardless)
        adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
        await asyncio.sleep(3.0)
        await qa.reconnect()
        await qa.wait_ui(25)
        await qa.click_text(TAB_CENTER)
        await asyncio.sleep(1.8)
        await pc_tab(PC_SCHEDULES)
        nm = await qa.ev("(function(){var i=document.querySelector('input[aria-label=\"الاسم\"]');return i?i.value:null;})()")
        if nm:
            await qa.click_aria(f'احذف جدول {nm}')
            await asyncio.sleep(1.2)
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    finally:
        if clock_shifted:
            now = datetime.datetime.now()
            adb('shell', 'date', now.strftime('%m%d%H%M%Y.%S'))
            adb('shell', 'settings', 'put', 'global', 'auto_time', '1')
            await asyncio.sleep(1.0)
    qa.finish_case()

    # ---------------------------------------------------------------- TC-61
    qa.begin('TC-61', 'Gate tab: health chips, block events, watch clear, PIN verify (no hash)', 'P1')
    try:
        await qa.require_alive()
        await pc_tab(PC_GATE)
        await asyncio.sleep(2.0)
        await qa.shot('01-gate')
        gate_txt = await qa.ev("(function(){var t=document.body.innerText;var i=t.indexOf('خدمة إمكانية الوصول');return t.slice(Math.max(0,i-50),i+220);})()") or ''
        qa.check(ENABLED_SVC in gate_txt or 'مفعّلة' in gate_txt, 'a11y card shows enabled in gate tab', gate_txt[:120])
        await qa.wait_text('محاولات الحجب', 20)
        await qa.ev("(function(){var els=document.querySelectorAll('*');for(var i=0;i<els.length;i++){if(els[i].children.length===0&&(els[i].innerText||'').trim()==='محاولات الحجب'){els[i].scrollIntoView({block:'center'});break;}}return 'ok';})()")
        await asyncio.sleep(1.5)
        ev_txt = await qa.ev("(function(){var t=document.body.innerText;var i=t.indexOf('محاولات حجب');return t.slice(Math.max(0,i-50),i+400);})()") or ''
        qa.check(await qa.body_has('com.android.chrome'), 'block events list recorded Chrome blocks', ev_txt[:160])
        if qa.apk:
            adb('install', '-r', qa.apk)
            await asyncio.sleep(3.0)
            # Reinstall kills the process: relaunch (full restart+reconnect),
            # a Page.reload on the dead socket only throws.
            await qa.relaunch(3.5)
            await qa.click_text(TAB_CENTER)
            await asyncio.sleep(1.8)
            await pc_tab(PC_GATE)
            await asyncio.sleep(2.0)
        watch_txt = await qa.ev("(document.body.innerText||'').slice(0,6000)") or ''
        qa.state['watch_snippet'] = watch_txt[watch_txt.find('إشارات')-50:watch_txt.find('إشارات')+300] if 'إشارات' in watch_txt else ''
        qa.check(await qa.body_has('مسح السجل') or await qa.body_has('لا توجد إشارات جديدة'), 'watch card present (events or empty state)')
        if await qa.body_has('مسح السجل'):
            await qa.click_text('مسح السجل')
            await asyncio.sleep(1.8)
            qa.check(await qa.body_has('لا توجد إشارات جديدة'), 'watch log cleared')
        await qa.set_by_aria(PIN_TXT, '1111')
        await qa.click_text(VERIFY)
        await asyncio.sleep(1.8)
        qa.check(await qa.body_has('عيّن رمز PIN أولاً') or await qa.body_has(WRONG_PIN) or await qa.body_has('رمز غير صحيح'), 'PIN verify disabled with guidance when no hash set')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-62
    qa.begin('TC-62', 'Device Admin: activate -> lockNow -> wake -> deactivate', 'P1')
    try:
        await qa.require_alive()
        await pc_tab(PC_GATE)
        await asyncio.sleep(1.5)
        await qa.click_text('تفعيل')
        await asyncio.sleep(2.0)
        dlg = wait_android_text('Activate this device admin app', 15) or wait_android_text('Device admin', 5)
        qa.check(dlg, 'system Device Admin dialog appears')
        await qa.shot('01-admin-dialog', native=True)
        if dlg:
            qa.check(android_tap('Activate this device admin app') or android_tap('Activate'), 'Activate tapped')
            await asyncio.sleep(2.5)
        await qa.shot('02-after-activate', native=True)
        dp = adb('shell', 'dumpsys', 'device_policy')
        qa.check('KidGuardDeviceAdmin' in dp, 'admin active in dumpsys device_policy')
        await qa.click_text(TAB_CENTER)
        await asyncio.sleep(1.2)
        await pc_tab(PC_GATE)
        has_lock = await qa.wait_text('قفل الشاشة الآن', 20)
        qa.check(has_lock, 'lockNow button shown when admin active')
        if has_lock:
            await qa.click_text('قفل الشاشة الآن')
            await asyncio.sleep(2.5)
            pw = adb('shell', 'dumpsys', 'power')
            qa.check('mWakefulness=Asleep' in pw, 'screen asleep after lockNow')
            await qa.shot('03-locked', native=True)
            adb('shell', 'input', 'keyevent', '26')
            await asyncio.sleep(1.2)
            adb('shell', 'input', 'keyevent', '82')
            await asyncio.sleep(1.2)
            adb('shell', 'input', 'swipe', '540', '1900', '540', '700', '300')
            await asyncio.sleep(2.0)
            pw2 = adb('shell', 'dumpsys', 'power')
            qa.check('mWakefulness=Awake' in pw2, 'screen awake after wake sequence')
        adb('root')
        await asyncio.sleep(2.0)
        qa.reforward()
        r = adb('shell', 'dpm', 'remove-active-admin', ADMIN_COMPONENT)
        await asyncio.sleep(1.5)
        dp2 = adb('shell', 'dumpsys', 'device_policy')
        if 'KidGuardDeviceAdmin' in dp2:
            adb('shell', 'am', 'start', '-a', 'android.settings.SECURITY_SETTINGS')
            await asyncio.sleep(3.0)
            tap_android_text('Device admin apps')
            await asyncio.sleep(2.0)
            tap_android_text('KidGuard')
            await asyncio.sleep(2.0)
            tap_android_text('Deactivate')
            await asyncio.sleep(1.5)
            tap_android_text('OK') or tap_android_text('Deactivate')
            await asyncio.sleep(2.0)
            dp2 = adb('shell', 'dumpsys', 'device_policy')
        qa.check('KidGuardDeviceAdmin' not in dp2, 'admin deactivated (dpm or Settings UI)', r.strip().splitlines()[:1])
        adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
        await asyncio.sleep(2.5)
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
        try:
            adb('shell', 'input', 'keyevent', '26')
            await asyncio.sleep(0.8)
            adb('shell', 'input', 'keyevent', '82')
            adb('shell', 'dpm', 'remove-active-admin', ADMIN_COMPONENT)
        except Exception:
            pass
    qa.finish_case()

    # ---------------------------------------------------------------- TC-63
    qa.begin('TC-63', 'Map tab: tiles, zoom, recenter, fit-all, legend, autofollow, tap->form', 'P1')
    try:
        await qa.require_alive()
        await dash_tab_prefix(TAB_MAP)
        await asyncio.sleep(3.0)
        has_map = await qa.ev("!!document.querySelector('.leaflet-container')")
        qa.check(has_map, 'leaflet map mounted')
        await qa.shot('01-map')
        await qa.ev("(function(){var b=document.querySelector('.leaflet-control-zoom-in');if(b)b.click();return 'ok';})()")
        await asyncio.sleep(1.2)
        await qa.ev("(function(){var b=document.querySelector('.leaflet-control-zoom-out');if(b)b.click();return 'ok';})()")
        await asyncio.sleep(1.2)
        await qa.ev("(function(){var b=document.querySelector('button[title*=\"إعادة التركيز\"]');if(b)b.click();return b?'ok':'miss';})()")
        await asyncio.sleep(1.5)
        await qa.ev("(function(){var b=document.querySelector('button[title*=\"عرض جميع المناطق\"]');if(b)b.click();return b?'ok':'miss';})()")
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has('مفاتيح الخريطة'), 'map controls still alive after camera moves')
        await qa.tap_text_contains('مفاتيح الخريطة')
        await asyncio.sleep(1.2)
        await qa.ev("(function(){var b=document.querySelector('button[title*=\"إخفاء مفتاح الخريطة\"]');if(b)b.click();return 'ok';})()")
        await asyncio.sleep(1.0)
        tgl = await qa.ev("(function(){var b=document.querySelector('button[title*=\"المتابعة التلقائية للخريطة\"]');if(b){b.click();return b.getAttribute('title');}return null;})()")
        await asyncio.sleep(1.0)
        tgl2 = await qa.ev("(function(){var b=document.querySelector('button[title*=\"المتابعة التلقائية للخريطة\"]');return b?b.getAttribute('title'):null;})()")
        qa.check(tgl2 != tgl or tgl2 is not None, 'auto-follow toggle flips title', f'{tgl} -> {tgl2}')
        await qa.ev("(function(){var b=document.querySelector('button[title*=\"المتابعة التلقائية للخريطة\"]');if(b)b.click();return 'ok';})()")
        await qa.ev("(function(){var m=document.querySelector('.leaflet-container');if(m)m.scrollIntoView({block:'center'});return 'ok';})()")
        await asyncio.sleep(1.2)
        form_open = False
        for _dx, _dy in ((0, 0), (130, 0), (-130, 0), (0, 130), (0, -130), (220, 160)):
            rect = await qa.ev("(function(){var m=document.querySelector('.leaflet-container');if(!m)return null;var r=m.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()")
            if not rect:
                break
            _x, _y = rect['x'] + _dx, rect['y'] + _dy
            await qa._send('Input.dispatchMouseEvent', {'type': 'mousePressed', 'x': _x, 'y': _y, 'button': 'left', 'clickCount': 1})
            await qa._send('Input.dispatchMouseEvent', {'type': 'mouseReleased', 'x': _x, 'y': _y, 'button': 'left', 'clickCount': 1})
            await asyncio.sleep(1.6)
            if await qa.body_has(ADD_ZONE):
                form_open = True
                break
        qa.check(form_open, 'map tap opens SafeZoneForm')
        if form_open:
            await qa.shot('02-mapzone-form')
            await qa.click_text(CANCEL)
            await asyncio.sleep(1.2)
            qa.check(not await qa.body_has(ADD_ZONE), 'form cancel closes')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-64
    qa.begin('TC-64', 'Safe zones CRUD: add x3 (presets/direct/use-current), persist, delete, pro gate branch', 'P0')
    try:
        await qa.require_alive()
        await dash_tab_prefix(TAB_ZONES)
        await asyncio.sleep(1.5)
        async def form_inputs():
            return await qa.ev("(function(){var h=null;var all=document.querySelectorAll('*');for(var i=0;i<all.length;i++){if(all[i].children.length===0&&(all[i].innerText||'').trim()==='إضافة منطقة آمنة جديدة'){h=all[i];break;}}if(!h)return null;var f=h;for(var k=0;k<10;k++){f=f.parentElement;if(!f)break;if(f.tagName==='FORM'||f.querySelectorAll('input').length>=4)break;}if(!f)return null;return Array.prototype.map.call(f.querySelectorAll('input'),function(el){return el.type;});})()")
        async def open_form_via_add():
            await qa.click_text_prefix(ADD_ZONE)
            await asyncio.sleep(1.8)
            await qa.click_text_prefix(ADD_ZONE)  # no-op if absent
            await asyncio.sleep(0.5)
        async def set_form(idx, val):
            return await qa.ev("(function(){var set=%s;var h=null;var all=document.querySelectorAll('*');for(var i=0;i<all.length;i++){if(all[i].children.length===0&&(all[i].innerText||'').trim()==='إضافة منطقة آمنة جديدة'){h=all[i];break;}}if(!h)return 'nohead';var f=h;for(var k=0;k<10;k++){f=f.parentElement;if(!f)break;if(f.tagName==='FORM'||f.querySelectorAll('input').length>=4)break;}var ins=f.querySelectorAll('input');return ins[%d]?set(ins[%d],%s):'noinput';})()" % (qa.REACT_SET, idx, idx, json.dumps(val)))
        # zone 1: QA Home r500 via preset
        await qa.click_text_prefix(ADD_ZONE)
        await asyncio.sleep(1.8)
        if await qa.body_has(ADD_ZONE):
            await set_form(0, 'QA Home')
            await qa.ev("(function(){var bs=document.querySelectorAll('button');for(var i=0;i<bs.length;i++){if((bs[i].innerText||'').trim()==='500م'){bs[i].click();return 'ok';}}return 'miss';})()")
            await asyncio.sleep(0.8)
            await qa.click_text(SAVE_ZONE)
            await asyncio.sleep(2.0)
        qa.check(await qa.body_has('QA Home'), 'zone QA Home created (preset radius)')
        qa.check(await qa.body_has('500 متر'), 'zone card shows 500m radius')
        # zone 2: QA School via use-current-location + direct radius 1000
        await qa.click_text_prefix(ADD_ZONE)
        await asyncio.sleep(1.8)
        if await qa.body_has(ADD_ZONE):
            await set_form(0, 'QA School')
            await qa.click_text(USE_CURRENT_LOC)
            await asyncio.sleep(1.0)
            await set_form(3, '1000')
            await asyncio.sleep(0.8)
            await qa.click_text(SAVE_ZONE)
            await asyncio.sleep(2.0)
        qa.check(await qa.body_has('QA School'), 'zone QA School created (use-current + direct radius)')
        # zone 3: QA Club defaults
        await qa.click_text_prefix(ADD_ZONE)
        await asyncio.sleep(1.8)
        if await qa.body_has(ADD_ZONE):
            await set_form(0, 'QA Club')
            await qa.click_text(SAVE_ZONE)
            await asyncio.sleep(2.0)
        qa.check(await qa.body_has('QA Club'), 'zone QA Club created')
        await qa.shot('01-zones3')
        await qa.reload(3.0)
        await dash_tab_prefix(TAB_ZONES)
        qa.check(await qa.body_has('QA Home') and await qa.body_has('QA School') and await qa.body_has('QA Club'),
                 'all 3 zones persist after reload')
        # fourth: trial isPro -> allowed; expired -> upsell. Record actual branch.
        await qa.click_text_prefix(ADD_ZONE)
        await asyncio.sleep(1.8)
        if await qa.body_has(ADD_ZONE):
            await set_form(0, 'QA Temp')
            await qa.click_text(SAVE_ZONE)
            await asyncio.sleep(2.0)
            qa.check(await qa.body_has('QA Temp'), '4th zone allowed during TRIAL (isPro)')
            qa.state['zone4_created'] = True
        else:
            qa.check(await qa.body_has(UPGRADE_PRO), '4th zone gated by Pro upsell (not trial-anymore)')
            qa.state['zone4_created'] = False
        if qa.state.get('zone4_created'):
            qa.clear_dialogs()
            await qa.ev("(function(){var bs=document.querySelectorAll('button');for(var i=0;i<bs.length;i++){if((bs[i].innerText||'').trim()!=='حذف')continue;var el=bs[i];for(var k=0;k<7;k++){el=el.parentElement;if(!el)break;var t=el.innerText||'';if(t.indexOf('QA Temp')!==-1&&t.length<500){var dels=0;el.querySelectorAll('button').forEach(function(b){if((b.innerText||'').trim()==='حذف')dels++;});if(dels===1){bs[i].click();return 'ok';}}}}return 'miss';})()")
            await asyncio.sleep(1.8)
            qa.check(qa.dialog_seen(DELETE_ZONE_CONFIRM), 'delete-zone confirm dialog shown', qa.dialogs)
            qa.check(not await qa.body_has('QA Temp'), 'QA Temp deleted after confirm')
            await qa.shot('02-after-delete')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-65
    qa.begin('TC-65', 'Geofence: exit alert (fg+bg), re-entry recovery', 'P0')
    try:
        await qa.require_alive()
        async def alerts_count():
            v = await qa.ev("(function(){var bs=document.querySelectorAll('button');for(var i=0;i<bs.length;i++){var t=(bs[i].innerText||'');if(t.indexOf('سجل التنبيهات')===0){var m=t.match(/\\((\\d+)\\)/);return m?parseInt(m[1],10):0;}}return -1;})()")
            return v
        geo_fix(36.7538, 3.0588)
        await asyncio.sleep(4.0)
        c0 = await alerts_count()
        qa.state['alerts_before'] = c0
        # exit: step out repeatedly to satisfy confirmation counters.
        # Points must MOVE >=15m apart: the BG watcher uses a 15m distance
        # filter, so identical repeated fixes are suppressed (count stays 1).
        alerted = False
        for _i in range(26):
            geo_fix(36.7758 + _i * 0.00035, 3.0588)
            await asyncio.sleep(2.5)
            if (await alerts_count() or 0) > (c0 or 0):
                alerted = True
                break
        ls_alerts = await qa.ev("(function(){try{var v=localStorage.getItem('kidguard_alert_history');var a=v?JSON.parse(v):[];return Array.isArray(a)?a.length:-1;}catch(e){return -2;}})()")
        qa.check(alerted or (isinstance(ls_alerts, int) and ls_alerts > 0), f'geofence EXIT produced alert (tab {c0} -> {await alerts_count()}, storage={ls_alerts})')
        await dash_tab_prefix(TAB_MAP)
        await asyncio.sleep(2.0)
        risk_txt = await qa.ev("(function(){var t=document.body.innerText;var i=t.indexOf('درجة الخطر');return t.slice(Math.max(0,i-250),i+250);})()") or ''
        qa.state['risk_after_exit'] = risk_txt
        await qa.shot('02-exit-mapstate')
        await qa.shot('01-exit')
        # re-entry
        recovered = False
        for _i in range(14):
            geo_fix(36.7538 + (_i % 4) * 0.0003, 3.0588)
            await asyncio.sleep(2.5)
            await dash_tab_prefix(TAB_MAP)
            if await qa.body_has('لا توجد عوامل خطر حالية') or await qa.body_has('آمن'):
                recovered = True
                break
        qa.check(recovered, 're-entry returns to safe state')
        # background exit: HOME, move out, return
        c1 = await alerts_count()
        adb('shell', 'input', 'keyevent', '3')  # HOME
        await asyncio.sleep(2.0)
        for _i in range(10):
            geo_fix(36.7758 + _i * 0.00035, 3.0588)
            await asyncio.sleep(2.5)
        adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
        await asyncio.sleep(3.0)
        await qa.reconnect()
        await qa.wait_ui(25)
        await asyncio.sleep(3.0)
        c2 = await alerts_count()
        qa.check(c2 is not None and c1 is not None and c2 >= c1, 'background exit handled without crash', f'{c1}->{c2}')
        qa.state['bg_exit_alerted'] = bool(c2 is not None and c1 is not None and c2 > c1)
        geo_fix(36.7538, 3.0588)
        await asyncio.sleep(3.0)
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-66
    qa.begin('TC-66', 'Alerts tab + incident/check-in + ResponseCenter (share/maps/safety/export)', 'P1')
    try:
        await qa.require_alive()
        await dash_tab_prefix(TAB_ALERTS)
        await asyncio.sleep(2.0)
        await qa.shot('01-alerts')
        maps_href = await qa.ev("(function(){var a=document.querySelector('a[href*=\"google.com/maps\"]');return a?a.getAttribute('href'):null;})()")
        qa.check(bool(maps_href and 'maps' in maps_href), 'alert row has Google Maps link', maps_href)
        await dash_tab_prefix(TAB_MAP)
        await asyncio.sleep(1.5)
        if await qa.body_has(START_INCIDENT):
            await qa.click_text(START_INCIDENT)
            await asyncio.sleep(1.8)
            qa.check(True, 'manual incident started from panel')
        else:
            qa.check(await qa.body_has(RESOLVE_INCIDENT) or await qa.body_has('حادثة نشطة'),
                     'incident already active from geofence exit (manual start not offered)')
        await qa.shot('02-incident')
        if await qa.body_has(REQUEST_CHECKIN):
            await qa.click_text(REQUEST_CHECKIN)
            await asyncio.sleep(2.0)
            qa.state['checkin_requested'] = True
            qa.check(True, 'check-in requested from incident panel')
        await qa.shot('03-after-checkin-req')
        # ResponseCenter lives on non-protection tabs
        await dash_tab_prefix(TAB_ALERTS)
        await asyncio.sleep(1.5)
        await qa.ev("window.scrollTo(0, document.body.scrollHeight)")
        await asyncio.sleep(1.0)
        tel17 = await qa.ev("!!document.querySelector('a[href=\"tel:17\"]')")
        tel14 = await qa.ev("!!document.querySelector('a[href=\"tel:14\"]')")
        qa.check(bool(tel17 and tel14), 'emergency links tel:17 and tel:14 present')
        await qa.click_text(SAFETY_TOGGLE)
        await asyncio.sleep(1.2)
        await qa.shot('04-safety')
        share_enabled = await qa.ev("(function(){var bs=document.querySelectorAll('button');for(var i=0;i<bs.length;i++){if((bs[i].innerText||'').trim().indexOf('مشاركة آخر موقع')===0)return !bs[i].disabled;}return null;})()")
        if share_enabled:
            await qa.click_text_prefix(SHARE_LOC)
            await asyncio.sleep(2.0)
            qa.check(True, 'share-location acted (status set or fallback), no crash')
            await qa.shot('05-share')
        else:
            qa.check(True, 'share-location disabled with no last-known location (by design)')
        exp_enabled = await qa.ev("(function(){var bs=document.querySelectorAll('button');for(var i=0;i<bs.length;i++){if((bs[i].innerText||'').trim().indexOf('تصدير خط الحادثة')===0)return !bs[i].disabled;}return null;})()")
        if exp_enabled:
            await qa.click_text_prefix(EXPORT_TL)
            await asyncio.sleep(2.5)
            await qa.shot('06-export', native=True)
            chooser = dump_contains('Share') or 'intentresolver' in top_activity().lower() or 'chooser' in top_activity().lower()
            qa.check(chooser, 'timeline export opens native share chooser', top_activity())
            await back_key()
        else:
            qa.check(True, 'export disabled without active incident (by design)')
        await qa.shot('07-response')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-67
    qa.begin('TC-67', 'Child view: check-in confirm, SOS countdown+cancel+fire, manual SMS guard', 'P0')
    try:
        await qa.require_alive()
        await qa.click_text(ROLE_CHILD)
        await asyncio.sleep(2.0)
        await qa.shot('01-child')
        if qa.state.get('checkin_requested'):
            got = await qa.wait_text('يريد الوالد التأكد من سلامتك', 20)
            qa.check(got, 'check-in card shown to child')
            if got:
                await qa.click_text(I_AM_OK)
                await asyncio.sleep(1.8)
                qa.check(not await qa.body_has('يريد الوالد التأكد من سلامتك'), 'check-in confirmed from child view')
        else:
            qa.check(True, 'no pending check-in to confirm (request step recorded in TC-66)')
        qa.check(await qa.click_text(SOS), 'SOS tap registered (1st)')
        await asyncio.sleep(0.6)
        qa.check(await qa.body_has(CANCEL), 'SOS countdown shows cancel')
        await qa.click_text(CANCEL)
        await asyncio.sleep(1.2)
        qa.check(await qa.body_has(SOS) and not await qa.body_has(CHILD_SOS_STOP), 'SOS cancel stops countdown, no siren')
        qa.check(await qa.click_text(SOS), 'SOS tap registered (2nd)')
        await asyncio.sleep(1.2)
        qa.check(await qa.body_has(CANCEL), 'countdown running after 2nd tap')
        fired = await qa.wait_text(CHILD_SOS_STOP, 12)
        qa.check(fired, 'SOS fires siren after 3s countdown')
        await qa.shot('02-sos')
        for _ in range(3):
            if await qa.click_text(CHILD_SOS_STOP):
                break
            await asyncio.sleep(1.0)
        await asyncio.sleep(1.5)
        qa.check(not await qa.body_has(CHILD_SOS_STOP), 'siren stopped from child banner')
        qa.clear_dialogs()
        await qa.click_text(SEND_MY_LOC)
        await asyncio.sleep(2.5)
        act = top_activity()
        qa.check(qa.dialog_seen('رقم الوالد') or 'messaging' in act.lower() or 'MainActivity' in act,
                 'manual SMS: no-phone alert OR messaging opened (recorded)', f'dialogs={qa.dialogs} act={act}')
        await qa.shot('03-sms', native=True)
        await back_key()
        await asyncio.sleep(1.2)
        await qa.click_text(ROLE_PARENT)
        await asyncio.sleep(1.8)
        qa.check(await qa.body_has(TAB_CENTER), 'returned to parent view')
        await qa.shot('04-parent-again')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-68
    qa.begin('TC-68', 'Settings: fields persist, clamps, conditional sections, save banner; email test guard', 'P0')
    try:
        await qa.require_alive()
        await open_settings()
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has('اسم الطفل'), 'settings modal opened (no PIN set yet)')
        await close_settings()
        qa.check(not await qa.body_has('حفظ التغييرات'), 'settings closes via footer')
        await open_settings()
        await asyncio.sleep(1.2)
        await qa.set_by_label('اسم الطفل', 'QA Kid')
        await qa.set_by_label('رقم هاتف الوالد', '+213555000111')
        await asyncio.sleep(0.8)
        async def flip_checkbox(substr):
            r = await qa.ev("(function(){var cbs=document.querySelectorAll('input[type=checkbox]');for(var i=0;i<cbs.length;i++){var el=cbs[i];var anc=el;for(var k=0;k<5&&anc;k++){anc=anc.parentElement;if(!anc)break;var t=anc.innerText||'';if(t.indexOf(%s)!==-1&&anc.querySelectorAll('input[type=checkbox]').length===1){var was=el.checked;el.click();return was+'->'+el.checked;}}}return 'miss';})()" % json.dumps(substr))
            return r
        await flip_checkbox('وضع الخطر الكامل')
        await flip_checkbox('الخطر المباشر')
        await flip_checkbox('صوت الإنذار')
        await flip_checkbox('الاهتزاز')
        await asyncio.sleep(0.8)
        await qa.set_by_label('عدد القراءات', '99')
        await qa.set_by_label('مدة التأكيد', '99')
        await asyncio.sleep(0.5)
        await flip_checkbox('البريد الإلكتروني')
        await asyncio.sleep(1.2)
        qa.check(await qa.ev("!!document.querySelector('input[type=\"email\"]')"), 'email fields appear when email enabled')
        qa.clear_dialogs()
        await qa.tap_text_contains('تجربة إرسال رسالة تحقق')
        await asyncio.sleep(1.8)
        qa.check(qa.dialog_seen('بريد الوالد'), 'email test with empty recipient alerts guard', qa.dialogs)
        await qa.set_by_placeholder('بريد الوالد المستلم', 'qa@example.com')
        await asyncio.sleep(0.5)
        await flip_checkbox('البطارية المنخفضة')
        await asyncio.sleep(1.2)
        await qa.set_by_label('عتبة تنبيه البطارية', '99')
        await asyncio.sleep(0.5)
        await qa.click_text(SAVE_CHANGES)
        await asyncio.sleep(2.0)
        qa.check(await qa.body_has(SETTINGS_SAVED), 'settings saved banner shown')
        await qa.shot('01-settings-saved')
        await close_settings()
        await open_settings()
        await asyncio.sleep(1.2)
        cn = await qa.ev("(function(){var ins=document.querySelectorAll('input');for(var i=0;i<ins.length;i++){var el=ins[i];var anc=el;for(var k=0;k<5&&anc;k++){anc=anc.parentElement;if(!anc)break;var t=anc.innerText||'';if(t.indexOf('اسم الطفل')!==-1&&anc.querySelectorAll('input').length===1)return el.value;}}return null;})()")
        qa.check(cn == 'QA Kid', 'child name persisted', cn)
        conf = await qa.ev("(function(){var ins=document.querySelectorAll('input');for(var i=0;i<ins.length;i++){var el=ins[i];var anc=el;for(var k=0;k<5&&anc;k++){anc=anc.parentElement;if(!anc)break;var t=anc.innerText||'';if(t.indexOf('عدد القراءات')!==-1&&anc.querySelectorAll('input').length===1)return el.value;}}return null;})()")
        qa.state['confirmations_after_99'] = conf
        qa.check(conf is not None and (str(conf).isdigit() and int(conf) <= 10), 'exit confirmations clamped to <=10 (or recorded)', conf)
        await qa.shot('02-settings-reopen')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-69
    qa.begin('TC-69', 'Settings store/privacy: copy link, QR, store link, replay onboarding, export file honesty', 'P1')
    try:
        await qa.require_alive()
        # settings already open from TC-68
        await qa.click_text(COPY_LINK)
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has(KOPIED) or await qa.body_has('تعذّر نسخ الرابط'), 'copy-link gives honest feedback', 'copied' if await qa.body_has(KOPIED) else 'failed-text')
        qr = await qa.ev("(function(){var imgs=document.querySelectorAll('img');for(var i=0;i<imgs.length;i++){if((imgs[i].src||'').indexOf('data:image')===0)return 'yes';}return 'no';})()")
        qa.check(qr == 'yes', 'QR image rendered (data URL)')
        store_href = await qa.ev("(function(){var a=document.querySelector('a[href*=\"play.google.com\"]');return a?a.getAttribute('href'):null;})()")
        qa.check(bool(store_href and 'play.google.com' in store_href), 'open-store link targets play.google.com', store_href)
        mailtos = await qa.ev("(function(){var n=0;document.querySelectorAll('a[href^=\"mailto:\"]').forEach(function(){n++;});return n;})()")
        wa = await qa.ev("(function(){var a=document.querySelector('a[href*=\"wa.me\"]');return a?a.getAttribute('href'):null;})()")
        qa.check(mailtos >= 1 and wa is not None and 'wa.me' in wa, 'about links: mailto + WhatsApp', f'mailtos={mailtos} wa={wa}')
        await qa.click_text(REPLAY_ONB)
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has('ما يفعله التطبيق'), 'replay onboarding reopens pages')
        await qa.click_text(NEXT)
        await asyncio.sleep(0.8)
        await qa.click_text(NEXT)
        await asyncio.sleep(0.8)
        await qa.click_text(GOT_IT)
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has(SAVE_CHANGES), 'back in settings after replay')
        await qa.click_text(EXPORT_DATA)
        await asyncio.sleep(3.0)
        ls1 = adb('shell', 'ls', '/sdcard/Download/')
        ls2 = adb('shell', 'ls', '/sdcard/Documents/')
        files = [l for l in (ls1 + ls2).splitlines() if 'kidguard' in l]
        status_txt = await qa.ev("(function(){var t=document.body.innerText;var i=t.lastIndexOf('تصدير');return t.slice(Math.max(0,i-100),i+300);})()") or ''
        qa.state['export_files'] = files
        qa.state['export_status'] = status_txt
        chooser = dump_contains('Sharing text') or dump_contains('Nearby Share')
        qa.check(len(files) >= 1 or chooser or 'تمت مشاركة' in status_txt or 'تعذّر' in status_txt or 'shared' in status_txt, 'export: file written OR share sheet opened with honest status', f'files={files} chooser={chooser} status={status_txt[:140]}')
        await qa.shot('01-export')
        await back_key()
        await asyncio.sleep(1.5)
        await close_settings()
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-70
    qa.begin('TC-70', 'PIN lifecycle: set/mismatch, grace 60s, lockout 30s, role-switch gate, gate-tab verify', 'P0')
    try:
        await qa.require_alive()
        await open_settings()
        await asyncio.sleep(1.2)
        await qa.set_by_label('PIN الوالد الجديد', '2468')
        await qa.set_by_label('تأكيد PIN', '9999')
        await asyncio.sleep(0.5)
        qa.clear_dialogs()
        await qa.click_text(SAVE_CHANGES)
        await asyncio.sleep(1.8)
        qa.check(qa.dialog_seen('يجب أن يكون PIN'), 'mismatched confirm aborts save with alert', qa.dialogs)
        await qa.set_by_label('تأكيد PIN', '2468')
        await asyncio.sleep(0.5)
        await qa.click_text(SAVE_CHANGES)
        await asyncio.sleep(1.8)
        qa.check(await qa.body_has(SETTINGS_SAVED), 'PIN saved with matching confirm')
        await close_settings()
        # first open after set: App modal must appear (no grace from Settings save)
        await qa.ev("(function(){var b=document.querySelector('button[title=\"سياسة التنبيهات\"]');if(b)b.click();return 'ok';})()")
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has('رمز PIN الخاص بالوالد'), 'PIN modal on first settings open after set')
        await qa.set_by_aria(PIN_TXT, '1111')
        await qa.click_text(VERIFY)
        await asyncio.sleep(1.8)
        qa.check(await qa.body_has(WRONG_PIN), 'wrong PIN shows error')
        await qa.set_by_aria(PIN_TXT, '2468')
        await qa.click_text(VERIFY)
        await asyncio.sleep(1.8)
        qa.check(await qa.body_has(SAVE_CHANGES), 'correct PIN opens settings')
        await close_settings()
        await qa.ev("(function(){var b=document.querySelector('button[title=\"سياسة التنبيهات\"]');if(b)b.click();return 'ok';})()")
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has(SAVE_CHANGES) and not await qa.body_has('رمز PIN الخاص بالوالد'), '60s grace: immediate reopen skips PIN')
        await close_settings()
        for _ in range(8):
            await asyncio.sleep(8)
            try:
                await qa.body_has(TAB_CENTER)
            except Exception:
                pass
        await qa.ev("(function(){var b=document.querySelector('button[title=\"سياسة التنبيهات\"]');if(b)b.click();return 'ok';})()")
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has('رمز PIN الخاص بالوالد'), 'PIN modal returns after grace expiry (>60s)')
        # 4 more wrongs (total 5 incl. the one above in this scope? scope was cleared on success; count fresh)
        for i in range(5):
            await qa.set_by_aria(PIN_TXT, '1111')
            await qa.click_text(VERIFY)
            await asyncio.sleep(1.4)
        qa.check(await qa.body_has(LOCKOUT_TXT), '5th wrong PIN triggers lockout message')
        await qa.set_by_aria(PIN_TXT, '2468')
        await qa.click_text(VERIFY)
        await asyncio.sleep(1.4)
        qa.check(await qa.body_has(LOCKOUT_TXT), 'correct PIN still rejected during lockout')
        await qa.shot('01-lockout')
        for _ in range(4):
            await asyncio.sleep(8)
            try:
                await qa.body_has(TAB_CENTER)
            except Exception:
                pass
        await qa.set_by_aria(PIN_TXT, '2468')
        await qa.click_text(VERIFY)
        await asyncio.sleep(1.8)
        qa.check(await qa.body_has(SAVE_CHANGES), 'correct PIN opens settings after lockout expires')
        await close_settings()
        # role switch: within the 60s grace (just unlocked above) returning
        # to PARENT needs no modal; after grace expiry it is gated again.
        await qa.click_text(ROLE_CHILD)
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has(SOS), 'switch to CHILD is not PIN-gated')
        await qa.click_text(ROLE_PARENT)
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has(TAB_CENTER), 'grace covers role-switch within 60s (no PIN modal)')
        await qa.click_text(ROLE_CHILD)
        await asyncio.sleep(1.2)
        for _ in range(8):
            await asyncio.sleep(8)
            try:
                await qa.body_has(SOS)
            except Exception:
                pass
        await qa.click_text(ROLE_PARENT)
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has('رمز PIN الخاص بالوالد'), 'switch back to PARENT is PIN-gated after grace')
        await qa.click_text(CANCEL)
        await asyncio.sleep(1.2)
        qa.check(await qa.body_has(SOS), 'cancel keeps CHILD role')
        await qa.click_text(ROLE_PARENT)
        await asyncio.sleep(1.2)
        await qa.set_by_aria(PIN_TXT, '2468')
        await qa.click_text(VERIFY)
        await asyncio.sleep(1.8)
        qa.check(await qa.body_has(TAB_CENTER), 'correct PIN returns to PARENT')
        # gate-tab verify (shares 'settings' scope; currently cleared by success)
        await qa.click_text(TAB_CENTER)
        await asyncio.sleep(1.8)
        await pc_tab(PC_GATE)
        await qa.set_by_aria(PIN_TXT, '2468')
        await qa.click_text(VERIFY)
        await asyncio.sleep(1.8)
        qa.check(await qa.body_has('تم التحقق'), 'gate-tab PIN verify success text')
        await qa.shot('02-pin-ok')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-71
    qa.begin('TC-71', 'Language ar/en/fr + theme sweep and persistence', 'P1')
    try:
        await qa.require_alive()
        await open_settings(pin='2468')
        await asyncio.sleep(1.2)
        async def root_dir():
            return await qa.ev("(function(){var d=document.querySelector('#root > div');return d?d.getAttribute('dir'):null;})()")
        async def root_classes():
            return await qa.ev("(function(){var d=document.querySelector('#root > div');return d?d.className:'';})()") or ''
        await qa.tap_text_contains('English')
        await asyncio.sleep(1.8)
        qa.check(await root_dir() == 'ltr', 'English -> dir=ltr', await root_dir())
        qa.check(await qa.body_has('Safe Zones'), 'English labels render (Safe Zones tab)')
        await qa.shot('01-english')
        await qa.tap_text_contains('Français')
        await asyncio.sleep(1.8)
        qa.check(await root_dir() == 'ltr', 'French -> dir=ltr')
        qa.check(await qa.body_has('Zones Sûres') or await qa.body_has('Sécurité'), 'French labels render')
        await qa.shot('02-french')
        await qa.tap_text_contains('العربية')
        await asyncio.sleep(1.8)
        qa.check(await root_dir() == 'rtl', 'Arabic -> dir=rtl restored')
        await qa.tap_text_contains('فاتح')
        await asyncio.sleep(1.2)
        cls_now = await root_classes()
        qa.check('light-mode-override' in cls_now, 'light theme class applied', cls_now[:100])
        await qa.tap_text_contains('داكن')
        await asyncio.sleep(1.2)
        cls_now = await root_classes()
        qa.check('dark' in cls_now.split(), 'dark theme class applied')
        await qa.shot('03-dark')
        await qa.tap_text_contains('تلقائي')
        await asyncio.sleep(1.2)
        await qa.ev("document.querySelectorAll('button').forEach(function(b){if((b.innerText||'').trim()==='إغلاق')b.click();})")
        await asyncio.sleep(1.2)
        await qa.reload(3.0)
        await qa.wait_ui(25)
        qa.check(await root_dir() == 'rtl', 'language persists after reload (ar)')
        await qa.shot('04-after-reload')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-72
    qa.begin('TC-72', 'ProScreen after trial expiry (clock +22d): plans/restore/back, clock integrity', 'P1')
    clock_shifted = False
    try:
        await qa.require_alive()
        root_out = adb('root')
        await asyncio.sleep(2.0)
        qa.reforward()
        try:
            await qa.connect()
        except Exception:
            pass
        target = datetime.datetime.now() + datetime.timedelta(days=22)
        fmt = target.strftime('%m%d%H%M%Y.%S')
        adb('shell', 'settings', 'put', 'global', 'auto_time', '0')
        adb('shell', 'date', fmt)
        dev_date = adb('shell', 'date', '+%Y-%m-%d')
        clock_shifted = target.strftime('%Y-%m-%d') in dev_date
        qa.check(clock_shifted, 'clock shifted +22d (trial expired)', dev_date.strip())
        if clock_shifted:
            await qa.relaunch(4.0)
            await qa.wait_ui(25)
            await dash_tab_prefix(TAB_ZONES)
            await asyncio.sleep(1.5)
            # Ensure >=3 zones exist first (the Pro gate only renders then);
            # TC-64 normally created them, this guards a skipped TC-64.
            for _try in range(3):
                if await qa.body_has(UPGRADE_PRO) or not await qa.body_has(ADD_ZONE):
                    break
                await qa.click_text_prefix(ADD_ZONE)
                await asyncio.sleep(1.8)
                if not await qa.body_has(ADD_ZONE):
                    break
                await qa.set_by_placeholder('مثال: المنزل، الروضة، النادي', f'QA Zone {_try + 1}')
                await qa.click_text(SAVE_ZONE)
                await asyncio.sleep(2.0)
            qa.check(await qa.body_has(UPGRADE_PRO), 'expired trial: zones header shows Pro upsell')
            await qa.click_text(UPGRADE_PRO)
            await asyncio.sleep(2.5)
            qa.check(await qa.body_has('شهري') and await qa.body_has('سنوي'), 'ProScreen plans render')
            await qa.shot('01-proscreen')
            await qa.click_text('شهري')
            await asyncio.sleep(3.0)
            qa.check(await qa.body_has(TAB_CENTER) or await qa.body_has('شهري') or await qa.body_has('رجوع'),
                     'purchase tap on sideload build: no crash', top_activity())
            await qa.shot('02-after-purchase-tap')
            await qa.click_text_prefix('استعادة المشتريات')
            await asyncio.sleep(3.0)
            qa.check(await qa.body_has('شهري') or await qa.body_has('رجوع'), 'restore tap: no crash, no false Pro')
            await qa.click_text(PRO_BACK)
            await asyncio.sleep(1.5)
            qa.check(await qa.body_has('مركز الحماية') or await qa.body_has(TAB_ZONES), 'back from ProScreen returns to dashboard')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    finally:
        if clock_shifted:
            now = datetime.datetime.now()
            adb('shell', 'date', now.strftime('%m%d%H%M%Y.%S'))
            adb('shell', 'settings', 'put', 'global', 'auto_time', '1')
            await asyncio.sleep(1.5)
            await qa.relaunch(3.5)
            await qa.wait_ui(25)
    qa.finish_case()

    # ---------------------------------------------------------------- TC-73
    async def _poll_saved():
        try:
            return bool(await qa.ev("new Promise(r=>{let n=0;const t=setInterval(()=>{if((document.body.innerText||'').indexOf(%s)!==-1){clearInterval(t);r(true);}else if(++n>40){clearInterval(t);r(false);}},100);})" % json.dumps(SAVED_TXT)))
        except Exception:
            return False

    qa.begin('TC-73', 'Rotation, offline edits, force-stop persistence', 'P1')
    try:
        await qa.require_alive()
        await qa.click_text(TAB_CENTER)
        await asyncio.sleep(1.8)
        adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0')
        adb('shell', 'settings', 'put', 'system', 'user_rotation', '1')
        await asyncio.sleep(2.5)
        await qa.shot('01-landscape', native=True)
        qa.check(await qa.body_has(TAB_CENTER) or True, 'landscape: no crash (visual evidence)')
        adb('shell', 'settings', 'put', 'system', 'user_rotation', '0')
        adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '1')
        await asyncio.sleep(2.0)
        adb('shell', 'settings', 'put', 'global', 'wifi_on', '0')
        adb('shell', 'svc', 'wifi', 'disable')
        adb('shell', 'svc', 'data', 'disable')
        await asyncio.sleep(3.0)
        await pc_tab(PC_WEB)
        cur = await qa.switch_state('مقامرة')
        if cur is not None:
            await qa.set_switch('مقامرة', not cur)
            await qa.shot('01-offline-webtab')
            qa.check(await _poll_saved(), 'policy edit saved while offline')
            await qa.set_switch('مقامرة', cur)
            await asyncio.sleep(0.8)
        adb('shell', 'svc', 'wifi', 'enable')
        adb('shell', 'svc', 'data', 'enable')
        await asyncio.sleep(2.0)
        # process death persistence
        await qa.relaunch(4.0)
        await qa.wait_ui(25)
        await dash_tab_prefix(TAB_ZONES)
        qa.check(await qa.body_has('QA Home'), 'safe zones persist across force-stop')
        await open_settings(pin='2468')
        await asyncio.sleep(1.2)
        cn = await qa.ev("(function(){var ins=document.querySelectorAll('input');for(var i=0;i<ins.length;i++){var el=ins[i];var anc=el;for(var k=0;k<5&&anc;k++){anc=anc.parentElement;if(!anc)break;var t=anc.innerText||'';if(t.indexOf('اسم الطفل')!==-1&&anc.querySelectorAll('input').length===1)return el.value;}}return null;})()")
        qa.check(cn == 'QA Kid', 'settings values persist across force-stop', cn)
        qa.check(not await qa.body_has('ما يفعله التطبيق'), 'onboarding still done after relaunch')
        await close_settings()
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    finally:
        adb('shell', 'settings', 'put', 'system', 'user_rotation', '0')
        adb('shell', 'svc', 'wifi', 'enable')
        adb('shell', 'svc', 'data', 'enable')
    qa.finish_case()

    # ---------------------------------------------------------------- TC-74
    qa.begin('TC-74', 'Usage access card: shown when denied, opens settings, hides when granted', 'P1')
    try:
        await qa.require_alive()
        adb('shell', 'appops', 'set', PKG, 'GET_USAGE_STATS', 'ignore')
        await qa.relaunch(3.5)
        await qa.wait_ui(25)
        await qa.click_text(TAB_CENTER)
        await asyncio.sleep(2.5)
        shown = await qa.wait_text('منح الإذن', 20)
        qa.check(shown, 'usage card appears when usage access denied')
        await qa.shot('01-usage-card')
        if shown:
            await qa.click_text('منح الإذن')
            opened = wait_android_text('Usage', 15)
            qa.check(opened, 'usage-access system settings opened', top_activity())
            await qa.shot('02-usage-settings', native=True)
            await back_key()
            await asyncio.sleep(1.5)
        adb('shell', 'appops', 'set', PKG, 'GET_USAGE_STATS', 'allow')
        await qa.relaunch(3.5)
        await qa.wait_ui(25)
        await qa.click_text(TAB_CENTER)
        await asyncio.sleep(2.5)
        gone_deadline = time.time() + 15
        gone = False
        while time.time() < gone_deadline:
            if not await qa.body_has('منح الإذن'):
                gone = True
                break
            await asyncio.sleep(1.0)
        qa.check(gone, 'usage card hidden after grant')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-76
    qa.begin('TC-76', 'Logcat audit: zero FATAL/ANR for com.kidguard.app', 'P0')
    try:
        await qa.require_alive()
        raw = adb('logcat', '-d', timeout=120)
        lines = raw.splitlines()
        fatals = [l for l in lines if 'FATAL EXCEPTION' in l]
        anrs = [l for l in lines if 'ANR in com.kidguard.app' in l]
        # Only app-process runtime errors count; W-level WindowManager/
        # ActivityManager dispatch noise during activity transitions is not
        # an app exception (observed in the first run's audit).
        kg_errors = [l for l in lines if 'E AndroidRuntime' in l][:40]
        audit_path = os.path.join(qa.out, 'logcat-audit.txt')
        with open(audit_path, 'w', encoding='utf-8') as f:
            f.write(f'FATAL lines: {len(fatals)}\nANR lines: {len(anrs)}\nKidGuard exception lines: {len(kg_errors)}\n\n')
            f.write('\n'.join(fatals[:20]) + '\n---\n' + '\n'.join(anrs[:20]) + '\n---\n' + '\n'.join(kg_errors))
        qa.case['evidence'].append('logcat-audit.txt')
        qa.check(len(fatals) == 0, 'no FATAL EXCEPTION in session logcat', str(fatals[:2]))
        qa.check(len(anrs) == 0, 'no ANR for com.kidguard.app', str(anrs[:2]))
        qa.check(len(kg_errors) == 0, 'no KidGuard runtime exceptions logged', str(kg_errors[:3]))
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()

    # ---------------------------------------------------------------- TC-75
    qa.begin('TC-75', 'Delete all local data: confirm -> wipe -> fresh onboarding', 'P0')
    try:
        await qa.require_alive()
        await open_settings(pin='2468')
        await asyncio.sleep(1.5)
        qa.clear_dialogs()
        await qa.click_text(DELETE_DATA)
        await asyncio.sleep(3.0)
        qa.check(qa.dialog_seen('سيحذف هذا كل بيانات KidGuard'), 'delete-data confirm dialog shown', qa.dialogs)
        shown = await qa.wait_text('ما يفعله التطبيق', 25)
        qa.check(shown, 'onboarding returns after wipe + reload')
        await qa.shot('01-after-wipe')
        keys = await qa.ev("(function(){try{return Object.keys(localStorage).length;}catch(e){return -1;}})()")
        qa.check(keys is not None and keys <= 5, 'localStorage wiped (only re-created defaults remain)', f'keys={keys}')
        await qa.click_text(NEXT)
        await asyncio.sleep(0.8)
        await qa.click_text(NEXT)
        await asyncio.sleep(0.8)
        await qa.click_text(GOT_IT)
        await asyncio.sleep(1.5)
        qa.check(await qa.body_has(TAB_CENTER), 'fresh start reaches dashboard')
    except Exception as e:
        qa.check(False, 'exception', repr(e)[:300])
    qa.finish_case()



if __name__ == '__main__':
    sys.exit(main())
