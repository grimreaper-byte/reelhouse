# "Sign in with your phone": finding Reelhouse on the network and waiting for a phone to approve the code.
import socket
import threading
import unittest

import helpers  # noqa: F401  (puts the add-on on sys.path)

from resources.lib import discovery, tvsignin
from resources.lib.api import ApiError


class Discovery(unittest.TestCase):
    def test_an_answer_is_the_address_that_answered_at_its_port(self):
        s = discovery.parse_answer(b'{"reelhouse":1,"id":"abc","name":"Home","version":"1","port":8484}', '192.168.0.3')
        self.assertEqual(s, {'id': 'abc', 'name': 'Home', 'version': '1', 'base': 'http://192.168.0.3:8484'})
        self.assertEqual(discovery.parse_answer('{"reelhouse":1,"id":"abc","port":9000}', '10.0.0.2')['name'], 'Reelhouse')

    def test_anything_else_is_ignored(self):
        for bad in (b'hello', b'{"reelhouse":2,"id":"a","port":8484}', b'{"reelhouse":1,"id":"","port":8484}',
                    b'{"reelhouse":1,"id":"a","port":0}', b'{"reelhouse":1,"id":"a","port":"8484"}', b'\xff\xfe'):
            self.assertIsNone(discovery.parse_answer(bad, '192.168.0.3'), bad)

    def test_look_collects_each_reelhouse_once(self):
        srv = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        srv.bind(('127.0.0.1', 0))
        questions = []

        def answer():
            srv.settimeout(3)
            try:
                for _ in range(2):
                    data, addr = srv.recvfrom(256)
                    questions.append(data)
                    srv.sendto(b'{"reelhouse":1,"id":"abc","name":"Home","port":8484}', addr)
            except OSError:
                pass

        t = threading.Thread(target=answer)
        t.start()
        try:
            found = discovery.look(['127.0.0.1', '127.0.0.1'], srv.getsockname()[1], wait=0.6)
        finally:
            t.join()
            srv.close()
        self.assertEqual([f['base'] for f in found], ['http://127.0.0.1:8484'])
        self.assertEqual(questions, [discovery.QUESTION, discovery.QUESTION])

    def test_targets_start_with_everyone(self):
        self.assertEqual(discovery.targets()[0], '255.255.255.255')


class FakeApi(object):
    def __init__(self, polls):
        self.polls = list(polls)
        self.calls = []
        self.codes = 0

    def post(self, path, body=None, **kw):
        self.calls.append((path, body))
        if path == '/api/auth/tv-code':
            self.codes += 1
            return {'code': 'K7M-4Q{}'.format(self.codes), 'poll': 'secret-{}'.format(self.codes), 'interval': 2,
                    'expiresAt': 600000, 'expiresIn': 600, 'server': {'name': 'Home'}}
        answer = self.polls.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


class WaitForApproval(unittest.TestCase):
    def run_it(self, api, cancel_after=None, clock=100):
        shown, slept = [], []

        def cancelled():
            return cancel_after is not None and len(slept) >= cancel_after

        result = tvsignin.wait_for_approval(api, 'Kodi on Test', lambda code, left: shown.append((code, left)),
                                            cancelled, lambda s: slept.append(s) and False, lambda: clock)
        return result, shown, slept

    def test_shows_the_code_and_signs_in_once_approved(self):
        api = FakeApi([{'status': 'waiting'}, {'status': 'approved', 'token': 't', 'user': {'username': 'dave'}}])
        result, shown, slept = self.run_it(api)
        self.assertEqual(result['token'], 't')
        self.assertEqual(result['server'], {'name': 'Home'}, 'the server name from the code, when the answer has none')
        self.assertEqual(api.calls[0], ('/api/auth/tv-code', {'device': 'Kodi on Test'}))
        self.assertEqual(api.calls[1], ('/api/auth/tv-code/poll', {'poll': 'secret-1'}))
        self.assertEqual(shown[0][0], 'K7M-4Q1')
        self.assertEqual(slept, [2, 2])

    def test_a_code_that_ran_out_is_replaced(self):
        api = FakeApi([{'status': 'expired'}, {'status': 'approved', 'token': 't', 'user': {'username': 'dave'}}])
        result, shown, _ = self.run_it(api)
        self.assertEqual(api.codes, 2)
        self.assertEqual([c for c, _ in shown], ['K7M-4Q1', 'K7M-4Q2'])
        self.assertEqual(result['token'], 't')

    def test_a_missed_answer_is_asked_again_and_a_refusal_comes_through(self):
        api = FakeApi([ApiError('no route'), {'status': 'approved', 'token': 't', 'user': {'username': 'dave'}}])
        self.assertEqual(self.run_it(api)[0]['token'], 't')
        with self.assertRaises(ApiError):
            self.run_it(FakeApi([ApiError('Too many TVs', 429)]))

    def test_a_clock_far_from_the_servers_keeps_the_code(self):
        # The server's expiresAt (600 s after its epoch) is long past by this clock: the code still lasts 10 minutes.
        api = FakeApi([{'status': 'waiting'}, {'status': 'approved', 'token': 't', 'user': {'username': 'dave'}}])
        result, shown, _ = self.run_it(api, clock=2000000000)
        self.assertEqual(result['token'], 't')
        self.assertEqual(api.codes, 1)
        self.assertEqual(shown[0][1], 1.0)

    def test_cancelling_stops_without_a_sign_in(self):
        api = FakeApi([{'status': 'waiting'}] * 10)
        result, _, slept = self.run_it(api, cancel_after=1)
        self.assertIsNone(result)
        self.assertEqual(len(slept), 1)
        self.assertEqual(len([c for c in api.calls if c[0].endswith('/poll')]), 0)


if __name__ == '__main__':
    unittest.main()
