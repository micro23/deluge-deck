"""Check a built egg against the staged or promoted Deluge Deck files."""
from configparser import ConfigParser
from email.parser import BytesParser
import gzip
import json
from pathlib import Path
import sys
from zipfile import ZipFile


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify(egg, plugin, version):
    package = plugin / 'deluge_deck'
    data = package / 'data'
    resources = data / 'resources'
    versioned = [data / ('deluge-deck-' + version + suffix)
                 for suffix in ('.js', '.css', '-style.js', '-plugin.js')]
    runtime = list(package.glob('*.py'))
    expected = runtime + versioned + [data / 'deluge-deck-plugin.js'] + list(data.glob('*.txt'))
    expected += [file for file in resources.rglob('*') if file.is_file() and not file.name.startswith('.')]
    names = {file.relative_to(plugin).as_posix() for file in expected}
    require({'__init__.py', 'core.py', 'gtk3ui.py', 'webui.py', 'speed_history.py'} <= {file.name for file in runtime},
            'Missing required plugin runtime')
    require(versioned[1].stat().st_size < 500, 'Optional CSS duplicates the style payload')
    require(versioned[3].read_bytes() == (data / 'deluge-deck-plugin.js').read_bytes(), 'Stale versioned bootstrap')
    manifest = json.loads((resources / 'manifest.json').read_text(encoding='utf-8'))
    require(manifest['themes'] and all((resources / name).is_file() for name in manifest['themes'].values()),
            'Missing theme resources')
    require(any((resources / 'assets').iterdir()), 'Missing packaged assets')
    with ZipFile(egg) as archive:
        entries = archive.namelist()
        require(len(entries) == len(set(entries)) and archive.testzip() is None, 'Duplicate or damaged egg entries')
        packaged = {name for name in entries if name.startswith('deluge_deck/') and not name.endswith('/')}
        compressed = {name for name in packaged if name.startswith('deluge_deck/data/resources/') and name.endswith('.gz')}
        difference = (packaged - compressed) ^ names
        require(not difference, 'Unexpected or missing egg files: ' + ', '.join(sorted(difference)))
        for file in expected:
            name = file.relative_to(plugin).as_posix()
            payload = archive.read(name)
            require(payload == file.read_bytes(), 'Stale egg content: ' + name)
            if file.suffix == '.py':
                compile(payload, name, 'exec')
            if (name.startswith('deluge_deck/data/resources/') and file.suffix in {'.json', '.css', '.svg', '.js'}
                    and len(payload) >= 1024 and name + '.gz' not in compressed):
                require(len(gzip.compress(payload, compresslevel=6, mtime=0)) >= len(payload),
                        'Missing compressed resource: ' + name)
        for name in compressed:
            require(name[:-3] in names and gzip.decompress(archive.read(name)) == archive.read(name[:-3]),
                    'Stale compressed resource: ' + name)
        metadata = BytesParser().parsebytes(archive.read('EGG-INFO/PKG-INFO'))
        require(metadata['Name'] == 'DelugeDeck' and metadata['Version'] == version, 'Incorrect egg metadata')
        entry_points = ConfigParser()
        entry_points.read_string(archive.read('EGG-INFO/entry_points.txt').decode())
        for role, target in [('core', 'CorePlugin'), ('gtk3ui', 'Gtk3UIPlugin'), ('gtkui', 'GtkUIPlugin'),
                             ('web', 'WebUIPlugin'), ('webui', 'WebUIPlugin')]:
            require(entry_points.get('deluge.plugin.' + role, 'DelugeDeck') == 'deluge_deck:' + target,
                    'Incorrect entry point: ' + role)


if __name__ == '__main__':
    verify(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])
