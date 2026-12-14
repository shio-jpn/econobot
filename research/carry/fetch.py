import json, sys, urllib.request, datetime
for sym in ["^N225", "^GSPC", "^SOX", "JPY=X"]:
    u = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}?period1=946684800&period2=1797000000&interval=1d"
    req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"})
    j = json.load(urllib.request.urlopen(req, timeout=60))["chart"]["result"][0]
    off = j["meta"].get("gmtoffset", 0)
    ts, c = j["timestamp"], j["indicators"]["quote"][0]["close"]
    rows = [(datetime.datetime.utcfromtimestamp(t + off).strftime("%Y-%m-%d"), x) for t, x in zip(ts, c) if x]
    json.dump(rows, open(f"data/{sym.strip('^').replace('=','')}.json", "w"))
    print(sym, len(rows), rows[0], rows[-1])
