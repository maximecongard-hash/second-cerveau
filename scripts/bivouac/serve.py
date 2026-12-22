import http.server,os,re
os.chdir(os.path.dirname(os.path.abspath(__file__)))
class H(http.server.SimpleHTTPRequestHandler):
    def do_POST(s):
        n=os.path.basename(s.path)
        if not re.fullmatch(r'[\w-]+\.jpg',n): return s.send_error(400)
        open(n,'wb').write(s.rfile.read(int(s.headers['Content-Length']))); s.send_response(200); s.end_headers()
http.server.ThreadingHTTPServer(('127.0.0.1',5191),H).serve_forever()
