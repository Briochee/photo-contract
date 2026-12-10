"""2026 federal, state, and supported New York local tax estimates.

Schedules are local and versioned. New York inputs follow the state IT-2105 schedules and
NYC/Yonkers guidance; results remain estimates rather than tax advice or a filed return.
"""

import json
from decimal import ROUND_HALF_UP, Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any

from backend.app.models import PhotographerProfile

TAX_YEAR = 2026
SOCIAL_SECURITY_WAGE_BASE = Decimal("184500")
STATE_SCHEDULE_PATH = Path(__file__).resolve().parents[1] / "data" / "state_income_tax_2026.json"
NYC_BRACKETS: dict[str, list[tuple[Decimal, Decimal]]] = {
    "single": [
        (Decimal("0"), Decimal(".03078")),
        (Decimal("12000"), Decimal(".03762")),
        (Decimal("25000"), Decimal(".03819")),
        (Decimal("50000"), Decimal(".03876")),
    ],
    "married_joint": [
        (Decimal("0"), Decimal(".03078")),
        (Decimal("21600"), Decimal(".03762")),
        (Decimal("45000"), Decimal(".03819")),
        (Decimal("90000"), Decimal(".03876")),
    ],
    "head_of_household": [
        (Decimal("0"), Decimal(".03078")),
        (Decimal("14400"), Decimal(".03762")),
        (Decimal("30000"), Decimal(".03819")),
        (Decimal("60000"), Decimal(".03876")),
    ],
}
NY_STANDARD_DEDUCTION = {
    "single": Decimal("8000"),
    "married_separate": Decimal("8000"),
    "married_joint": Decimal("16050"),
    "head_of_household": Decimal("11200"),
    "qualifying_surviving_spouse": Decimal("16050"),
}
FEDERAL_BRACKETS: dict[str, list[tuple[Decimal, Decimal]]] = {
    "single": [
        (Decimal("0"), Decimal(".10")),
        (Decimal("12400"), Decimal(".12")),
        (Decimal("50400"), Decimal(".22")),
        (Decimal("105700"), Decimal(".24")),
        (Decimal("201775"), Decimal(".32")),
        (Decimal("256225"), Decimal(".35")),
        (Decimal("640600"), Decimal(".37")),
    ],
    "married_separate": [
        (Decimal("0"), Decimal(".10")),
        (Decimal("12400"), Decimal(".12")),
        (Decimal("50400"), Decimal(".22")),
        (Decimal("105700"), Decimal(".24")),
        (Decimal("201775"), Decimal(".32")),
        (Decimal("256225"), Decimal(".35")),
        (Decimal("384350"), Decimal(".37")),
    ],
    "married_joint": [
        (Decimal("0"), Decimal(".10")),
        (Decimal("24800"), Decimal(".12")),
        (Decimal("100800"), Decimal(".22")),
        (Decimal("211400"), Decimal(".24")),
        (Decimal("403550"), Decimal(".32")),
        (Decimal("512450"), Decimal(".35")),
        (Decimal("768700"), Decimal(".37")),
    ],
    "head_of_household": [
        (Decimal("0"), Decimal(".10")),
        (Decimal("17700"), Decimal(".12")),
        (Decimal("67450"), Decimal(".22")),
        (Decimal("105700"), Decimal(".24")),
        (Decimal("201750"), Decimal(".32")),
        (Decimal("256200"), Decimal(".35")),
        (Decimal("640600"), Decimal(".37")),
    ],
    "qualifying_surviving_spouse": [
        (Decimal("0"), Decimal(".10")),
        (Decimal("24800"), Decimal(".12")),
        (Decimal("100800"), Decimal(".22")),
        (Decimal("211400"), Decimal(".24")),
        (Decimal("403550"), Decimal(".32")),
        (Decimal("512450"), Decimal(".35")),
        (Decimal("768700"), Decimal(".37")),
    ],
}
FEDERAL_STANDARD_DEDUCTION = {
    "single": Decimal("16100"),
    "married_separate": Decimal("16100"),
    "married_joint": Decimal("32200"),
    "head_of_household": Decimal("24150"),
    "qualifying_surviving_spouse": Decimal("32200"),
}
QBI_THRESHOLD = {
    "married_joint": Decimal("403500"),
    "married_separate": Decimal("201775"),
    "single": Decimal("201750"),
    "head_of_household": Decimal("201750"),
    "qualifying_surviving_spouse": Decimal("403500"),
}
ADDITIONAL_MEDICARE_THRESHOLD = {
    "married_joint": Decimal("250000"),
    "married_separate": Decimal("125000"),
    "single": Decimal("200000"),
    "head_of_household": Decimal("200000"),
    "qualifying_surviving_spouse": Decimal("200000"),
}


def _cents(cents: int | None) -> Decimal:
    return Decimal(cents or 0) / 100


def _to_cents(amount: Decimal) -> int:
    return int((amount * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _bracket_tax(taxable_income: Decimal, brackets: list[tuple[Decimal, Decimal]]) -> Decimal:
    """Apply progressive brackets represented as lower bounds and marginal rates."""
    taxable_income = max(taxable_income, Decimal("0"))
    total = Decimal("0")
    for index, (floor, rate) in enumerate(brackets):
        if taxable_income <= floor:
            break
        ceiling = brackets[index + 1][0] if index + 1 < len(brackets) else taxable_income
        total += (min(taxable_income, ceiling) - floor) * rate
    return total


@lru_cache(maxsize=1)
def state_schedules() -> dict[str, Any]:
    """Load the bundled 2026 state schedule table."""
    with STATE_SCHEDULE_PATH.open(encoding="utf-8") as source:
        return json.load(source)


def list_states() -> list[dict[str, str | bool]]:
    return [
        {"code": code, "name": value["name"], "wage_income_tax": value["wage_income_tax"]}
        for code, value in sorted(state_schedules()["jurisdictions"].items())
    ]


def tax_profile_ready(profile: PhotographerProfile | None) -> bool:
    ready = bool(
        profile
        and profile.tax_worker_type in {"w9", "w2"}
        and profile.tax_state
        and profile.tax_filing_status in FEDERAL_BRACKETS
    )
    if not ready or profile.tax_state != "NY":
        return ready
    return profile.tax_locality in {"none", "nyc", "yonkers"} and (
        profile.tax_worker_type != "w9" or profile.tax_mctd_zone in {"none", "zone1", "zone2"}
    )


def _nyc_school_tax_credit(
    ny_agi: Decimal, city_taxable_income: Decimal, status: str, claimed_as_dependent: bool
) -> Decimal:
    """Estimate 2026 NYC school credits for a resident who is not another filer’s dependent."""
    if claimed_as_dependent:
        return Decimal("0")
    credit = Decimal("0")
    joint = status in {"married_joint", "qualifying_surviving_spouse"}
    if ny_agi <= Decimal("250000"):
        credit += Decimal("125") if joint else Decimal("63")
    if city_taxable_income <= Decimal("500000"):
        threshold, base = {
            "married_joint": (Decimal("21600"), Decimal("37")),
            "qualifying_surviving_spouse": (Decimal("21600"), Decimal("37")),
            "head_of_household": (Decimal("14400"), Decimal("25")),
        }.get(status, (Decimal("12000"), Decimal("21")))
        if city_taxable_income <= threshold:
            credit += city_taxable_income * Decimal("0.00171")
        else:
            credit += base + (city_taxable_income - threshold) * Decimal("0.00228")
    return credit


def tax_schedule_available(year: int) -> bool:
    """Return whether this release includes schedules for the requested tax year."""
    return year == TAX_YEAR


def calculate_tax_estimate(
    profile: PhotographerProfile,
    earnings: list[dict[str, Any]],
    *,
    additional_payment: dict[str, int | str] | None = None,
) -> dict[str, int | str | bool]:
    """Estimate income/payroll taxes from annual records, optionally adding one payment."""
    if not tax_profile_ready(profile):
        raise ValueError("Complete tax type, state, and filing status in Settings first")

    w9_profit = Decimal("0")
    w2_wages = Decimal("0")
    federal_withheld = _cents(profile.tax_other_federal_withheld_cents)
    state_withheld = _cents(profile.tax_other_state_withheld_cents)
    fica_withheld = _cents(profile.tax_other_fica_withheld_cents)
    local_withheld = _cents(profile.tax_other_local_withheld_cents)
    for row in earnings:
        worker_type = row.get("tax_worker_type") or profile.tax_worker_type
        gross = _cents(row.get("taxable_income_cents", row.get("gross_cents")))
        expenses = _cents(row.get("business_expenses_cents"))
        if worker_type == "w9":
            w9_profit += gross - expenses
        elif worker_type == "w2":
            w2_wages += gross
        federal_withheld += _cents(row.get("federal_withheld_cents"))
        state_withheld += _cents(row.get("state_withheld_cents"))
        fica_withheld += _cents(row.get("fica_withheld_cents"))
        local_withheld += _cents(row.get("local_withheld_cents"))

    if additional_payment:
        amount = _cents(
            int(additional_payment.get("taxable_income_cents", additional_payment["gross_cents"]))
        )
        fee = _cents(int(additional_payment.get("service_fee_cents", 0)))
        if additional_payment.get("tax_worker_type") == "w9":
            w9_profit += amount - fee
        else:
            w2_wages += amount

    other_income = _cents(profile.tax_other_annual_income_cents)
    other_ss_wages = _cents(profile.tax_other_social_security_wages_cents)
    status = profile.tax_filing_status
    total_income = w9_profit + w2_wages + other_income
    se_net = max(w9_profit, Decimal("0")) * Decimal("0.9235")
    social_security_remaining = max(
        SOCIAL_SECURITY_WAGE_BASE - other_ss_wages - w2_wages,
        Decimal("0"),
    )
    se_tax = Decimal("0")
    if se_net >= Decimal("400"):
        se_tax = min(se_net, social_security_remaining) * Decimal("0.124")
        se_tax += se_net * Decimal("0.029")
    combined_medicare_income = se_net + w2_wages + other_ss_wages
    additional_medicare = max(
        combined_medicare_income - ADDITIONAL_MEDICARE_THRESHOLD[status], Decimal("0")
    ) * Decimal("0.009")
    w2_ss_wages = min(w2_wages, max(SOCIAL_SECURITY_WAGE_BASE - other_ss_wages, Decimal("0")))
    w2_fica = w2_ss_wages * Decimal("0.062") + w2_wages * Decimal("0.0145")

    half_se_deduction = se_tax / 2
    taxable_before_qbi = max(
        total_income - half_se_deduction - FEDERAL_STANDARD_DEDUCTION[status], Decimal("0")
    )
    qbi = Decimal("0")
    if w9_profit > 0 and taxable_before_qbi <= QBI_THRESHOLD[status]:
        qbi = min(
            max(w9_profit - half_se_deduction, Decimal("0")) * Decimal("0.20"),
            taxable_before_qbi,
        )
    federal_income_tax = _bracket_tax(taxable_before_qbi - qbi, FEDERAL_BRACKETS[status])

    schedules = state_schedules()
    state = schedules["jurisdictions"][profile.tax_state]
    state_income_tax = Decimal("0")
    local_income_tax = Decimal("0")
    local_income_tax_name = "Local income tax not estimated for this state"
    nyc_school_credit = Decimal("0")
    mctmt_tax = Decimal("0")
    state_taxable = Decimal("0")
    if state["wage_income_tax"]:
        state_status = (
            "married_joint"
            if status in {"married_joint", "qualifying_surviving_spouse"}
            else "head_of_household"
            if status == "head_of_household" and "head_of_household" in state["brackets"]
            else "single"
        )
        personal_status = status if status in state["personal_exemption"] else state_status
        state_standard = Decimal(
            str(
                NY_STANDARD_DEDUCTION[state_status]
                if profile.tax_state == "NY"
                else state["standard_deduction"][state_status]
            )
        )
        personal = state["personal_exemption"][personal_status]
        if state.get("federal_taxable_income_starting_point"):
            state_taxable = max(taxable_before_qbi - qbi, Decimal("0"))
        elif state.get("uses_federal_standard_deduction"):
            state_taxable = max(
                total_income - half_se_deduction - FEDERAL_STANDARD_DEDUCTION[status],
                Decimal("0"),
            )
        else:
            state_taxable = max(total_income - half_se_deduction - state_standard, Decimal("0"))
        if profile.tax_state == "NY":
            state_taxable = max(
                state_taxable - Decimal(1000 * (profile.tax_dependents or 0)), Decimal("0")
            )
        if not personal["credit"]:
            state_taxable = max(state_taxable - Decimal(str(personal["amount"])), Decimal("0"))
        brackets = [
            (Decimal(str(floor)), Decimal(str(rate)))
            for floor, rate in state["brackets"][state_status]
        ]
        state_income_tax = _bracket_tax(state_taxable, brackets)
        if personal["credit"]:
            credit = Decimal(str(personal["amount"]))
            if "phaseout_threshold" in personal:
                state_agi = max(total_income - half_se_deduction, Decimal("0"))
                phaseout = max(
                    state_agi - Decimal(str(personal["phaseout_threshold"])), Decimal("0")
                ) * Decimal("0.013")
                credit = max(credit - phaseout, Decimal("0"))
            state_income_tax = max(state_income_tax - credit, Decimal("0"))

        if profile.tax_state == "NY":
            if profile.tax_locality == "nyc":
                nyc_status = (
                    "married_joint"
                    if status in {"married_joint", "qualifying_surviving_spouse"}
                    else "head_of_household"
                    if status == "head_of_household"
                    else "single"
                )
                local_income_tax = _bracket_tax(state_taxable, NYC_BRACKETS[nyc_status])
                local_income_tax_name = "New York City resident income tax"
                ny_agi = max(total_income - half_se_deduction, Decimal("0"))
                nyc_school_credit = _nyc_school_tax_credit(
                    ny_agi,
                    state_taxable,
                    status,
                    profile.tax_claimed_as_dependent,
                )
            elif profile.tax_locality == "yonkers":
                local_income_tax = state_income_tax * Decimal("0.1675")
                local_income_tax_name = "Yonkers resident tax surcharge"
            else:
                local_income_tax_name = "No New York City or Yonkers resident tax"

            if profile.tax_worker_type == "w9" and profile.tax_mctd_zone in {"zone1", "zone2"}:
                zone_rate = (
                    Decimal("0.0060")
                    if profile.tax_mctd_zone == "zone1"
                    else Decimal("0.0034")
                )
                mctmt_tax = max(se_net - Decimal("150000"), Decimal("0")) * zone_rate

    federal_income_tax_cents = _to_cents(federal_income_tax)
    self_employment_tax_cents = _to_cents(se_tax)
    employee_fica_cents = _to_cents(w2_fica)
    additional_medicare_tax_cents = _to_cents(additional_medicare)
    state_income_tax_cents = _to_cents(state_income_tax)
    local_income_tax_cents = _to_cents(local_income_tax)
    mctmt_tax_cents = _to_cents(mctmt_tax)
    gross_tax_cents = sum(
        (
            federal_income_tax_cents,
            self_employment_tax_cents,
            employee_fica_cents,
            additional_medicare_tax_cents,
            state_income_tax_cents,
            local_income_tax_cents,
            mctmt_tax_cents,
        )
    )
    total_tax_cents = max(gross_tax_cents - _to_cents(nyc_school_credit), 0)
    total_withheld = federal_withheld + state_withheld + local_withheld + fica_withheld
    return {
        "tax_year": TAX_YEAR,
        "tax_state": profile.tax_state,
        "tax_state_name": state["name"],
        "tax_worker_type": profile.tax_worker_type,
        "filing_status": status,
        "federal_income_tax_cents": federal_income_tax_cents,
        "self_employment_tax_cents": self_employment_tax_cents,
        "employee_fica_cents": employee_fica_cents,
        "additional_medicare_tax_cents": additional_medicare_tax_cents,
        "state_income_tax_cents": state_income_tax_cents,
        "local_income_tax_cents": local_income_tax_cents,
        "local_income_tax_name": local_income_tax_name,
        "local_income_tax_applicable": bool(
            profile.tax_state == "NY" and profile.tax_locality in {"nyc", "yonkers"}
        ),
        "nyc_school_tax_credit_cents": _to_cents(nyc_school_credit),
        "mctmt_tax_cents": mctmt_tax_cents,
        "mctmt_applicable": bool(
            profile.tax_state == "NY"
            and profile.tax_worker_type == "w9"
            and profile.tax_mctd_zone in {"zone1", "zone2"}
        ),
        "total_tax_cents": total_tax_cents,
        "federal_withheld_cents": _to_cents(federal_withheld),
        "state_withheld_cents": _to_cents(state_withheld),
        "local_withheld_cents": _to_cents(local_withheld),
        "fica_withheld_cents": _to_cents(fica_withheld),
        "remaining_estimate_cents": max(total_tax_cents - _to_cents(total_withheld), 0),
        "recorded_net_business_income_cents": _to_cents(w9_profit),
        "recorded_w2_wages_cents": _to_cents(w2_wages),
        "other_annual_income_cents": _to_cents(other_income),
        "tax_dependents": profile.tax_dependents,
    }
