"""Run with no args to synchronize all independent paper accounts. Never use exchange keys."""
import json, sys, time, urllib.request, urllib.error, getpass, concurrent.futures, re
HOST='https://pulse-scope-k7q4.workspace-727787.chatgpt.site'
PAIRS=[c+'USDT' for c in 'BTC ETH SOL BNB XRP DOGE ADA LINK AVAX SUI'.split()]
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None
opener=urllib.request.build_opener(NoRedirect)
def query(path):
    with opener.open('https://fapi.binance.com/fapi/v1/'+path,timeout=30) as r:
        return json.load(r)
def market(symbol='BTCUSDT'):
    assert symbol in PAIRS
    def bars(path,frame):
        rows=query(path+'?symbol='+symbol+'&interval='+frame+'&limit=499')
        return [[int(b[0]),*map(float,b[1:6])] for b in rows]
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        d=pool.submit(bars,'klines','1d')
        f=pool.submit(bars,'klines','4h')
        m=pool.submit(bars,'markPriceKlines','4h')
        rates=[[int(r['fundingTime']),float(r['fundingRate']),float(r['markPrice'])] for r in query('fundingRate?symbol='+symbol+'&limit=500') if r.get('markPrice')]
        data=dict(symbol=symbol,four=f.result(),daily=d.result(),markBars=m.result(),rates=rates)
    data['at']=int(time.time()*1000)
    return data
def run(token,report,symbol):
    def request(path,data=None):
        path+=('&' if '?' in path else '?')+'symbol='+symbol
        req=urllib.request.Request(HOST+'/api/paper'+path,data=json.dumps(data).encode() if data else None,headers={'OAI-Sites-Authorization':'Bearer '+token,'Content-Type':'application/json'})
        with opener.open(req,timeout=45) as r:
            return json.load(r)
    if report=='history':
        ob=request('?mode=history')
        return {k:{key:ob[k][key] for key in ['equity','closed','wins','losses','payoff','factor','fees','funding','dd','skipped','checked']} for k in ['ai','base']}|{'start':ob['start'],'at':ob['at']}
    if report=='read':
        return request('?brief=1')
    if report:
        return request('/report?date='+report)
    data=market(symbol)
    written=request('/sync?brief=1',data)
    saved=request('?brief=1')
    if saved['symbol']!=symbol or not saved['hasMark'] or not saved['hasRates'] or saved['asOf']<written['asOf'] or written['start']!=saved['start'] or abs(time.time()-saved['asOf']/1000)>120:
        raise ValueError('Stale or inconsistent persisted result')
    return saved
if __name__=='__main__':
    arg=sys.argv[1] if len(sys.argv)>1 else 'sync'
    if arg=='market':
        print(json.dumps(market()))
    else:
        assert arg in ('sync','history','read') or re.fullmatch(r'\d{4}-\d{2}-\d{2}',arg)
        pairs=sys.argv[2:] or PAIRS
        assert all(s in PAIRS for s in pairs)
        token=getpass.getpass('Site token> ')
        def one(s):
            for i in range(2):
                try:
                    return run(token,None if arg=='sync' else arg,s)
                except Exception as e:
                    if i:return {'error':type(e).__name__,'code':getattr(e,'code',None)}
                    time.sleep(3)
        with concurrent.futures.ThreadPoolExecutor(3) as pool:
            result=dict(zip(pairs,pool.map(one,pairs)))
        print(json.dumps(result,ensure_ascii=False))
        if any('error' in a for a in result.values()):sys.exit(1)
