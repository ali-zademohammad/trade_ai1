import json
import runpy
import sys
import time
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch


class DemoBridge(unittest.TestCase):
    def test_account_gate(self):
        for mode in [0, 2]:
            with TemporaryDirectory(dir=".") as d:
                script = Path(d) / 'mt5_demo.py'
                script.write_bytes(Path('mt5_demo.py').read_bytes())
                tick = SimpleNamespace(bid=1.2, time=time.time(), time_msc=int(time.time()*1000))
                mt = SimpleNamespace(initialize=lambda: True, shutdown=lambda: None,
                                     account_info=lambda: SimpleNamespace(trade_mode=mode),
                                     symbol_select=lambda *_: True, symbol_info_tick=lambda _: tick)
                prices = []
                def stop(_):
                    prices.extend(json.loads(script.with_name('.mt5.local').read_text())['rates'])
                    raise SystemExit()
                with patch.dict(sys.modules, MetaTrader5=mt), patch('time.sleep', stop):
                    with self.assertRaises(SystemExit):
                        runpy.run_path(str(script))
                self.assertEqual(bool(prices), mode == 0)


if __name__ == '__main__':
    unittest.main()
