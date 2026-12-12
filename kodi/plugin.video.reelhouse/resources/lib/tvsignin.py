# "Sign in with your phone" (server/devicecodes.js): Kodi asks Reelhouse for a short code and shows it; someone
# approves it in the Reelhouse app on their phone (Settings → Sign in a TV) or in the web app (Your account → Sign
# in a TV), and Kodi's next look collects its own sign-in. No password is typed on the TV. A code that runs out is
# replaced while the dialog stays open.
from .api import ApiError

EXPIRED = 'expired'


def wait_for_approval(api, device, show, cancelled, sleep, now):
    """Shows codes until one is approved: the sign-in ({token, user, server}), or None when cancelled.

    show(code, fraction_left) puts the code on screen; cancelled() says whether the person gave up; sleep(seconds)
    waits and answers True when Kodi is closing. ApiError comes through when Reelhouse refuses a code.
    """
    while True:
        started = api.post('/api/auth/tv-code', {'device': device})
        code, poll = started['code'], started['poll']
        interval = min(30, max(1, int(started.get('interval') or 2)))
        # On Kodi's clock, which may be far from the server's (its expiresAt).
        total = float(min(3600, max(1, int(started.get('expiresIn') or 600))))
        expires = now() + total
        server = (started.get('server') or {}).get('name')
        while True:
            show(code, max(0.0, (expires - now()) / total))
            if cancelled() or sleep(interval) or cancelled():
                return None
            try:
                answer = api.post('/api/auth/tv-code/poll', {'poll': poll})
            except ApiError as err:
                if err.status:
                    raise
                continue  # no answer this time: ask again
            status = answer.get('status')
            if status == 'approved':
                if server and not (answer.get('server') or {}).get('name'):
                    answer['server'] = {'name': server}
                return answer
            if status != 'waiting' or now() > expires + 5:
                break  # ran out (or Reelhouse restarted): a new code
