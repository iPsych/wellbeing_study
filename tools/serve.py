#!/usr/bin/env python3
"""
Local test server for the experiment:

    python3 tools/serve.py            ->  http://localhost:8080/index.html
    python3 tools/serve.py 9000       (another port)

Use it instead of `python3 -m http.server`, which lacks three things browsers need here:
  * no caching, so an edited script or clip is really what the browser runs after a reload
    (otherwise Chrome may keep using its cached copy for up to an hour);
  * byte-range requests, needed to seek in videos (Safari will not play video without them);
  * the right content types for .mjs and .wasm files.
It only listens on this computer.
"""
import http.server
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Handler(http.server.SimpleHTTPRequestHandler):
	extensions_map = {
		**http.server.SimpleHTTPRequestHandler.extensions_map,
		".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm",
		".mp4": "video/mp4", ".webm": "video/webm", ".csv": "text/csv",
	}

	def __init__(self, *args, **kwargs):
		super().__init__(*args, directory=ROOT, **kwargs)

	def end_headers(self):
		self.send_header("Cache-Control", "no-store")
		self.send_header("Accept-Ranges", "bytes")
		super().end_headers()

	def send_head(self):
		self._remaining = None
		path = self.translate_path(self.path)
		match = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", "").strip())
		if not match or not os.path.isfile(path) or match.groups() == ("", ""):
			return super().send_head()
		size = os.path.getsize(path)
		first, last = match.groups()
		if first == "":  # the last N bytes
			start, end = max(0, size - int(last)), size - 1
		else:
			start, end = int(first), min(int(last) if last else size - 1, size - 1)
		if start >= size or start > end:
			self.send_response(416)
			self.send_header("Content-Range", f"bytes */{size}")
			self.end_headers()
			return None
		source = open(path, "rb")
		source.seek(start)
		self._remaining = end - start + 1
		self.send_response(206)
		self.send_header("Content-Type", self.guess_type(path))
		self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
		self.send_header("Content-Length", str(self._remaining))
		self.end_headers()
		return source

	def copyfile(self, source, outputfile):
		if self._remaining is None:
			return super().copyfile(source, outputfile)
		while self._remaining > 0:
			chunk = source.read(min(64 * 1024, self._remaining))
			if not chunk:
				break
			outputfile.write(chunk)
			self._remaining -= len(chunk)

	def log_message(self, format, *args):
		if not (len(args) > 1 and str(args[1]) in ("200", "206", "304")):
			super().log_message(format, *args)  # only show problems


if __name__ == "__main__":
	port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
	server = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
	print(f"Serving {ROOT}\nOpen http://localhost:{port}/index.html   (add ?windowed to stay out of full screen)\nCtrl-C to stop.")
	try:
		server.serve_forever()
	except KeyboardInterrupt:
		pass
