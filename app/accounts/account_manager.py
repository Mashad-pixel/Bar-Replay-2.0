from dataclasses import dataclass, asdict
from decimal import Decimal, ROUND_HALF_UP
from datetime import datetime, timezone
from typing import Dict, List
import uuid

D = lambda x: Decimal(str(x))
Q2 = Decimal("0.01")


def round_money(v: Decimal) -> Decimal:
    return v.quantize(Q2, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class LedgerEntry:
    entry_id: str
    account_id: str
    timestamp: int
    event_type: str  # INITIAL_DEPOSIT, OPENING_FEE, REALIZED_PNL, CLOSING_FEE, LIQUIDATION_FEE
    amount: float
    balance_after: float
    ref_id: str
    note: str

    def to_dict(self) -> dict:
        return asdict(self)


class TradingAccount:
    """
    Decimal-accurate simulation account:
    - Minimum initial capital: $1,000 USD (rejects anything < $1,000).
    - `initial_capital` is IMMUTABLE after account creation.
    - Tracks immutable AccountLedger entries for auditability and exact step-backward restoration.
    """

    MIN_INITIAL_CAPITAL = Decimal("1000.00")

    def __init__(
        self,
        initial_capital: Decimal = Decimal("100000"),
        name: str = "Primary Replay Account",
        base_currency: str = "USD",
        account_id: str = None,
    ):
        cap = D(initial_capital)
        if cap < self.MIN_INITIAL_CAPITAL:
            raise ValueError(f"Initial capital must be at least ${self.MIN_INITIAL_CAPITAL} (received ${cap}).")
        self.account_id: str = account_id or f"ACC-{uuid.uuid4().hex[:8].upper()}"
        self.name: str = name
        self.base_currency: str = base_currency
        self._initial_capital: Decimal = round_money(cap)
        self.current_balance: Decimal = round_money(cap)
        self.created_at: str = datetime.now(timezone.utc).isoformat()
        self.ledger: List[LedgerEntry] = [
            LedgerEntry(
                entry_id=f"LDG-{uuid.uuid4().hex[:8].upper()}",
                account_id=self.account_id,
                timestamp=0,
                event_type="INITIAL_DEPOSIT",
                amount=float(self._initial_capital),
                balance_after=float(self.current_balance),
                ref_id=self.account_id,
                note="Fixed starting simulation capital",
            )
        ]

    @property
    def initial_capital(self) -> Decimal:
        return self._initial_capital

    def record_ledger(self, timestamp: int, event_type: str, amount: Decimal, ref_id: str, note: str = ""):
        amt = round_money(D(amount))
        self.current_balance = round_money(self.current_balance + amt)
        self.ledger.append(
            LedgerEntry(
                entry_id=f"LDG-{uuid.uuid4().hex[:8].upper()}",
                account_id=self.account_id,
                timestamp=int(timestamp),
                event_type=event_type,
                amount=float(amt),
                balance_after=float(self.current_balance),
                ref_id=ref_id,
                note=note,
            )
        )

    def snapshot(self) -> dict:
        return {
            "account_id": self.account_id,
            "name": self.name,
            "base_currency": self.base_currency,
            "initial_capital": str(self._initial_capital),
            "current_balance": str(self.current_balance),
            "created_at": self.created_at,
            "ledger": [e.to_dict() for e in self.ledger],
        }

    @classmethod
    def from_snapshot(cls, snap: dict) -> "TradingAccount":
        acc = cls(
            initial_capital=Decimal(snap["initial_capital"]),
            name=snap["name"],
            base_currency=snap.get("base_currency", "USD"),
            account_id=snap["account_id"],
        )
        acc.current_balance = Decimal(snap["current_balance"])
        acc.created_at = snap["created_at"]
        acc.ledger = [LedgerEntry(**e) for e in snap["ledger"]]
        return acc
