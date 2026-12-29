#!/usr/bin/env python3
"""python -B servidor/test_estado.py · players of a region added up over its servers, against fake game servers."""
import importlib.util, json, os, socket, struct, sys, tempfile, threading, types, unittest

if sys.platform == 'win32':
    sys.modules.setdefault('fcntl', types.ModuleType('fcntl'))  # only main() locks, on the server
sys.modules.setdefault('yaml', types.ModuleType('yaml'))
AQUI = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('estado', os.path.join(AQUI, 'sc-launcher-estado.py'))
estado = importlib.util.module_from_spec(spec)
spec.loader.exec_module(estado)


def servidor(online):
    """A game server that answers status pings; returns its port."""
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    s.listen(5)

    def atiende():
        while True:
            c, _ = s.accept()
            with c:
                c.recv(256)
                texto = json.dumps({'players': {'max': 100, 'online': online}, 'favicon': 'x' * 9000}).encode()
                cuerpo = b'\0' + estado.varint(len(texto)) + texto
                c.sendall(estado.varint(len(cuerpo)) + cuerpo)
    threading.Thread(target=atiende, daemon=True).start()
    return s.getsockname()[1]


def puerto_cerrado():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


class Prueba(unittest.TestCase):
    def salas(self, texto):
        fd, f = tempfile.mkstemp()
        with os.fdopen(fd, 'w') as h:
            h.write(texto)
        self.addCleanup(os.unlink, f)
        estado.SALAS = f
        return estado.salas()

    def test_as_before_without_the_file(self):
        estado.SALAS = '/does/not/exist.json'
        self.assertEqual(estado.salas(), {})
        self.assertEqual(estado.en_region(servidor(57), []), 57)
        self.assertIsNone(estado.en_region(puerto_cerrado(), []))

    def test_adds_up_every_server(self):
        kanto, sala = servidor(57), servidor(41)
        self.assertEqual(estado.en_region(kanto, [('127.0.0.1', sala)]), 98)
        self.assertEqual(estado.en_region(kanto, [('127.0.0.1', puerto_cerrado())]), 57)
        self.assertIsNone(estado.en_region(puerto_cerrado(), [('127.0.0.1', sala)]), 'the way in is closed')

    def test_reads_the_file(self):
        self.assertEqual(self.salas('{"kanto": ["10.0.0.9:25581", "sala.local:1"], "kalos": []}'),
                         {'kanto': [('10.0.0.9', 25581), ('sala.local', 1)]})
        for malo in ('', '[]', '{"kanto": 3}', 'no'):
            self.assertEqual(self.salas(malo), {}, malo)
        self.assertEqual(self.salas('{"otra": ["a:1"], "kanto": ["a", ":1", "a:x", "a:99999", "b:2"]}'), {'kanto': [('b', 2)]})


if __name__ == '__main__':
    unittest.main()
