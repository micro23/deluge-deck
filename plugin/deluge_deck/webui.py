"""Inject the compiled Deluge Deck SPA into Deluge WebUI."""

from functools import lru_cache
import hashlib
from pathlib import Path
import re

from deluge.plugins.pluginbase import WebPluginBase
import pkg_resources
from deluge import component
from twisted.web.static import File

from . import __version__


def resource(filename):
    return pkg_resources.resource_filename('deluge_deck', f'data/{filename}')


def transfer_encoding(request, has_gzip):
    header = b','.join(request.requestHeaders.getRawHeaders(b'accept-encoding', []))
    weights = {}
    for entry in header.lower().split(b','):
        match = re.fullmatch(rb'\s*(gzip|identity|\*)\s*(?:;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*', entry)
        if match:
            weights[match[1]] = float(match[2] or 1)
    wildcard = weights.get(b'*')
    gzip_weight = weights.get(b'gzip', wildcard or 0) if has_gzip else 0
    identity = weights.get(b'identity', 0 if wildcard == 0 else -1)
    if gzip_weight > 0 and gzip_weight >= identity:
        return 'gzip'
    return 'identity' if identity != 0 else None


@lru_cache(maxsize=8)
def document_tag(path, revision):
    # Cache by file revision so replacing even a same-version local build works.
    return b'"' + hashlib.sha256(path.read_bytes()).hexdigest().encode('ascii') + b'"'


class ThemeFile(File):
    def render_GET(self, request):
        path = Path(self.path)
        if not path.is_file():
            return super().render_GET(request)
        compressed = path.with_suffix(path.suffix + '.gz')
        has_gzip = compressed.is_file()
        if has_gzip:
            request.setHeader(b'vary', b'Accept-Encoding')
        encoding = transfer_encoding(request, has_gzip)
        if encoding is None:
            request.setHeader(b'vary', b'Accept-Encoding')
            request.setResponseCode(406)
            return b''
        selected = compressed if encoding == 'gzip' else path
        if path.name in ('manifest.json', 'deck-base.css'):
            request.setHeader(b'cache-control', b'no-cache')
            stat = selected.stat()
            tag = document_tag(selected, (stat.st_ino, stat.st_ctime_ns, stat.st_mtime_ns, stat.st_size))
            request.setHeader(b'etag', tag)
            # Extracted eggs can have an older timestamp after a rollback.
            # Only the actual bytes establish freshness at these stable URLs.
            request.requestHeaders.removeHeader(b'if-modified-since')
            tags = b','.join(request.requestHeaders.getRawHeaders(b'if-none-match', []))
            if any(value.strip() in (b'*', tag, b'W/' + tag) for value in tags.split(b',')):
                request.setResponseCode(304)
                return b''
        elif re.search(r'-[\w-]{8,}\.[\w]+$', path.name):
            request.setHeader(b'cache-control', b'public, max-age=31536000, immutable')
        # Twisted serves the selected representation with its MIME type,
        # Content-Encoding, byte ranges, and HEAD semantics.
        return File(str(compressed)).render_GET(request) if encoding == 'gzip' else super().render_GET(request)

    render_HEAD = render_GET


class WebUI(WebPluginBase):
    # Deluge receives this dependency order. The app also listens for the
    # bootstrap-ready event because browsers may complete injected scripts out
    # of order when a hosted page is already busy.
    scripts = [
        resource(f'deluge-deck-{__version__}-style.js'),
        resource(f'deluge-deck-{__version__}-plugin.js'),
        resource(f'deluge-deck-{__version__}.js'),
    ]
    debug_scripts = scripts
    # The startup script paints the loading screen. Shared rules, the selected
    # theme, and its artwork come from the static resource directory.
    # Keep the legacy optional stylesheet registration as a harmless stub.
    stylesheets = [resource(f'deluge-deck-{__version__}.css')]
    debug_stylesheets = stylesheets
    # Resolving a directory in a zipped egg verifies every file in it. Use
    # the same extracted assets when Deluge Web reconnects to the daemon.
    _resources_path = resource('resources')

    def enable(self):
        self._resource_parent = component.get('DelugeWeb').top_level
        self._theme_resources = ThemeFile(self._resources_path)
        self._resource_parent.putChild(b'deluge-deck-resources', self._theme_resources)
        # Deluge 2.1 and 2.2 drop the Web plugin manager's daemon event
        # subscriptions on disconnect and omit them on restart. Restore the
        # native handlers so disabling Deck removes its scripts after reconnect.
        try:
            manager = component.get('Web.PluginManager')
        except KeyError:
            return
        from deluge.ui.client import client
        for event, method in (('PluginEnabledEvent', '_on_plugin_enabled_event'),
                              ('PluginDisabledEvent', '_on_plugin_disabled_event')):
            callback = getattr(manager, method, None)
            if callback:
                client.deregister_event_handler(event, callback)
                client.register_event_handler(event, callback)

    def disable(self):
        parent = getattr(self, '_resource_parent', None)
        if parent and parent.children.get(b'deluge-deck-resources') is getattr(self, '_theme_resources', None):
            del parent.children[b'deluge-deck-resources']
