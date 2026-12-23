import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "checklib"))
from checklib import REPO, check, finish

want = json.load(open(os.path.join(HERE, "solution", "answer.json"), encoding="utf-8"))


def got():
    with open(os.path.join(REPO, "answer.json"), encoding="utf-8-sig") as f:
        return json.load(f)


@check("release")
def _():
    assert re.fullmatch(r"payments\s+v?2\.8\.1", str(got()["release"]).strip()), got()["release"]


@check("common")
def _():
    assert re.search(r"1[ ,.']?000|100[ ,.']?000|thousand|four[- ]digit", got()["common"], re.I), got()["common"]


for name in ("first_failure", "payments_lost", "customers", "amount_lost"):
    @check(name.replace("_", "-"))
    def _(name=name):
        assert got()[name] == want[name], f"{got()[name]} instead of {want[name]}"

finish()
