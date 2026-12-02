"""Load one source-only egg using Deluge's cross-version discovery settings.

Real Deluge plugin base classes are used with isolated RPC registrars; this
checks plugin loading and resources without connecting to a daemon or GTK.
"""

import gc
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import types
import zipfile


def main():
    root = Path(__file__).resolve().parent.parent
    version = json.loads((root / 'package.json').read_text())['version']
    eggs = list((root / 'plugin/dist').glob('*.egg'))
    assert len(eggs) == 1, f'Expected one egg, found {eggs}'
    egg_path = eggs[0]
    digest, name = Path(str(egg_path) + '.sha256').read_text().split()
    assert name == egg_path.name
    assert hashlib.sha256(egg_path.read_bytes()).hexdigest() == digest
    with zipfile.ZipFile(egg_path) as archive:
        assert archive.testzip() is None
        assert not any(name.endswith(('.pyc', '.pyo', '.so', '.pyd', '.dll', '.dylib'))
                       for name in archive.namelist()), 'Egg must contain source only'
        for name in archive.namelist():
            if name.endswith('.py'):
                compile(archive.read(name), name, 'exec')

    with tempfile.TemporaryDirectory(prefix='deluge-deck-load-') as cache:
        os.environ['PYTHON_EGG_CACHE'] = cache
        import pkg_resources
        import deluge.component as component
        import deluge.configmanager
        deluge.configmanager.set_config_dir(cache)

        # CorePluginBase does not need Deluge's transport server. Import only
        # its RPC marker decorator so this check avoids unrelated TLS/rencode
        # dependencies while still checking that the history method is exported.
        rpcserver = types.ModuleType('deluge.core.rpcserver')

        def export(func):
            func._rpcserver_export = True
            return func

        rpcserver.export = export
        sys.modules['deluge.core.rpcserver'] = rpcserver

        # These are the discovery settings used by Deluge 2's plugin manager.
        environment = pkg_resources.Environment(
            [str(egg_path.parent)], platform=None, python=None)
        distribution = environment['DelugeDeck'][0]
        assert distribution.version == version
        distribution.activate()

        class Registrar(component.Component):
            def __init__(self, name):
                super().__init__(name)
                self.objects = {}

            def register_object(self, obj, name):
                self.objects[name] = obj

            def deregister_object(self, obj):
                self.objects = {name: value for name, value in self.objects.items()
                                if value is not obj}

        class SessionSource(component.Component):
            def __init__(self):
                super().__init__('Core')

            def get_session_status(self, keys):
                return {'payload_download_rate': 12345, 'payload_upload_rate': 6789}

        class StatusFields(component.Component):
            def __init__(self):
                super().__init__('CorePluginManager')
                self.fields = {}

            def register_status_field(self, name, callback):
                self.fields[name] = callback

            def deregister_status_field(self, name):
                del self.fields[name]

        status_fields = StatusFields()
        session_source = SessionSource()
        # Isolated registrars and telemetry source avoid a real daemon.
        rpc = Registrar('RPCServer')
        json_rpc = Registrar('JSON')
        from twisted.web.resource import Resource
        web_server = Registrar('DelugeWeb')
        web_server.top_level = Resource()
        groups = ['core', 'gtk3ui', 'gtkui', 'webui', 'web']
        for group in groups:
            entry_group = 'deluge.plugin.' + group
            wrapper = distribution.load_entry_point(entry_group, 'DelugeDeck')
            instance = wrapper('DelugeDeck')
            assert instance.plugin.__class__.__module__.startswith('deluge_deck.')
            instance.enable()
            if group == 'core':
                assert 'deck_padding_indices' in status_fields.fields
                instance.plugin._sample()
                history = instance.plugin.get_speed_history(300000, 600)
                assert history['samples'][-1][1:] == [12345, 6789]
                assert Path(instance.plugin.history_path).parent == Path(cache)
                assert getattr(instance.plugin.get_speed_history, '_rpcserver_export', False)
            if group in ('webui', 'web'):
                static_root = web_server.top_level.children[b'deluge-deck-resources']
                assert (Path(os.fsdecode(static_root.path)) / 'deck-base.css').is_file()
                manifest = json.loads((Path(os.fsdecode(static_root.path)) / 'manifest.json').read_text())
                assert len(manifest['themes']) == 38
                assert all((Path(os.fsdecode(static_root.path)) / name).is_file() for name in manifest['themes'].values())
                resources = instance.plugin.scripts + instance.plugin.stylesheets
                assert len(resources) == 4
                for resource in resources:
                    assert Path(resource).is_file() and Path(resource).stat().st_size > 0
                    assert f'deluge-deck-{version}' in Path(resource).name
            instance.disable()
            if group == 'core':
                assert not status_fields.fields
                assert 'delugedeck' not in rpc.objects
                assert not instance.plugin.sampler.running and not instance.plugin.saver.running
                component.deregister(instance.plugin)
                # Deluge creates a fresh wrapper when a plugin is re-enabled.
                instance = wrapper('DelugeDeck')
                instance.enable()
                restored = rpc.objects['delugedeck'].get_speed_history()
                assert restored['samples'][-1][1:] == [12345, 6789]
                instance.disable()
                assert 'delugedeck' not in rpc.objects
            json_rpc.deregister_object(instance.plugin)
            component.deregister(instance.plugin)
            del instance
            gc.collect()
        # Keep registrars alive until all plugin destructors have run.
        component.deregister(status_fields)
        component.deregister(session_source)
        component.deregister(rpc)
        component.deregister(json_rpc)
        component.deregister(web_server)
    print(f'{egg_path.name}: all five entry points and WebUI resources loaded '
          f'on Python {sys.version.split()[0]}')


if __name__ == '__main__':
    main()
