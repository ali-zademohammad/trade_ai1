"""Local read-only quotes. Run beside Vite on Windows with a logged-in demo terminal."""
from pathlib import Path
import time, json, os
import MetaTrader5 as mt

target = Path(__file__).with_name(".mt5.local")
tmp = target.with_suffix(".tmp")
symbols = os.getenv("MT5_SYMBOLS", "EURUSD,GBPUSD,XAUUSD").split(",")
if not mt.initialize():
    raise SystemExit("Open MetaTrader 5 and log in to LiteFinance Demo.")
try:
    while True:
        account = mt.account_info()
        if not account or account.trade_mode != getattr(mt, "ACCOUNT_TRADE_MODE_DEMO", 0):
            raise SystemExit("Only a demo account is allowed.")
        rates = []
        for symbol in symbols:
            symbol = symbol.strip()
            if not mt.symbol_select(symbol, True):
                continue
            tick = mt.symbol_info_tick(symbol)
            if tick and tick.bid > 0 and abs(time.time() - tick.time) < 14:
                rates.append(dict(symbol=symbol[:6].upper(),price=tick.bid,timestamp=tick.time_msc))
        tmp.write_text(json.dumps(dict(demo=True,rates=rates),allow_nan=False),encoding="utf-8")
        tmp.replace(target)
        time.sleep(3)
finally:
    target.unlink(missing_ok=True)
    mt.shutdown()
