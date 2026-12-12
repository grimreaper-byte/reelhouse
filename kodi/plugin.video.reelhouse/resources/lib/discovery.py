# Finding Reelhouse on the home network (server/remote/discovery.js), for "Sign in with your phone": a question sent
# as a broadcast to UDP 8484, answered by each Reelhouse there with its id, name and HTTP port, from its own address.
import json
import socket
import time

PORT = 8484
QUESTION = b'reelhouse-discover v1'
WAIT = 1.5


def parse_answer(data, address):
    """One answer from `address` as {id, name, version, base}, or None for anything else."""
    try:
        a = json.loads(data.decode('utf-8') if isinstance(data, bytes) else data)
    except (ValueError, UnicodeDecodeError):
        return None
    if not isinstance(a, dict) or a.get('reelhouse') != 1 or not a.get('id'):
        return None
    port = a.get('port')
    if not isinstance(port, int) or not 0 < port < 65536:
        return None
    return {'id': str(a['id']), 'name': a.get('name') or 'Reelhouse', 'version': a.get('version') or '',
            'base': 'http://{}:{}'.format(address, port)}


def targets():
    """Everyone on the network, and this network's own broadcast address (guessed as a /24, as most homes are)."""
    out = ['255.255.255.255']
    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            probe.connect(('192.0.2.1', 9))  # sends nothing: only picks the address this machine would use
            own = probe.getsockname()[0]
        finally:
            probe.close()
        if not own.startswith('127.'):
            out.append(own.rsplit('.', 1)[0] + '.255')
    except OSError:
        pass
    return out


def look(to=None, port=PORT, wait=WAIT):
    """Asks and collects the answers for `wait` seconds: each Reelhouse once, in the order they answered."""
    found = []
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        s.bind(('', 0))
        for t in (to if to is not None else targets()):
            try:
                s.sendto(QUESTION, (t, port))
            except OSError:
                pass  # no route there: the others may still answer
        until = time.time() + wait
        while True:
            left = until - time.time()
            if left <= 0:
                break
            s.settimeout(left)
            try:
                data, (address, _) = s.recvfrom(1024)
            except socket.timeout:
                break
            except OSError:
                continue  # e.g. a refused target reported here on Windows
            server = parse_answer(data, address)
            if server and not any(f['id'] == server['id'] for f in found):
                found.append(server)
    finally:
        s.close()
    return found
