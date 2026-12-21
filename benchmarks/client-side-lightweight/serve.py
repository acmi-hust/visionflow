from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
import os
os.chdir(Path(__file__).resolve().parent)
if __name__=='__main__':
    ThreadingHTTPServer(('127.0.0.1', 8765),SimpleHTTPRequestHandler).serve_forever()
