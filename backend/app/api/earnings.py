"""Earnings history, payment calculator, and local tax estimates."""

from collections import defaultdict
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from backend.app.database import get_session
from backend.app.models import Booking, EarningRecord, Invoice, Payment, PhotographerProfile
from backend.app.schemas import EarningsRecordInput, PaymentEstimateInput
from backend.app.services.pricing import calculate_payment_service_fee_cents, money_to_cents
from backend.app.services.taxes import (
    TAX_YEAR,
    calculate_tax_estimate,
    list_states,
    tax_profile_ready,
    tax_schedule_available,
)

router = APIRouter(prefix="/api/earnings", tags=["earnings"])
Period = Literal["last_month", "three_months", "six_months", "year", "ytd"]


def _profile(session: Session) -> PhotographerProfile | None:
    return session.scalar(select(PhotographerProfile).order_by(PhotographerProfile.id).limit(1))


def _records(
    session: Session, start: date, end: date, profile: PhotographerProfile | None
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    payments = session.scalars(
        select(Payment)
        .options(
            selectinload(Payment.invoice)
            .selectinload(Invoice.booking)
            .selectinload(Booking.client),
            selectinload(Payment.invoice).selectinload(Invoice.payments),
        )
        .where(Payment.paid_at >= start, Payment.paid_at <= end)
        .order_by(Payment.paid_at, Payment.id)
    ).all()
    taxable_paid_by_payment: dict[int, int] = {}
    seen_invoices: set[int] = set()
    for payment in payments:
        if payment.invoice_id in seen_invoices:
            continue
        seen_invoices.add(payment.invoice_id)
        invoice = payment.invoice
        paid_before = 0
        tax_before = 0
        for related_payment in sorted(invoice.payments, key=lambda row: (row.paid_at, row.id)):
            paid_after = min(paid_before + related_payment.amount_cents, invoice.total_cents)
            if invoice.total_cents:
                tax_after = int(
                    (Decimal(invoice.tax_cents * paid_after) / invoice.total_cents).quantize(
                        Decimal("1"), rounding=ROUND_HALF_UP
                    )
                )
            else:
                tax_after = 0
            if paid_after >= invoice.total_cents:
                tax_after = invoice.tax_cents
            taxable_paid_by_payment[related_payment.id] = related_payment.amount_cents - (
                tax_after - tax_before
            )
            paid_before = paid_after
            tax_before = tax_after
    for payment in payments:
        worker_type = payment.tax_worker_type or (profile.tax_worker_type if profile else None)
        event_name = payment.invoice.booking.event_name
        fee_cents = payment.service_fee_cents
        rows.append(
            {
                "id": f"payment-{payment.id}",
                "source": "invoice_payment",
                "earned_at": payment.paid_at.isoformat(),
                "event_date": payment.invoice.booking.event_date.isoformat(),
                "description": f"{event_name} · {payment.invoice.invoice_ref}",
                "reference": payment.invoice.invoice_ref,
                "tax_worker_type": worker_type,
                "gross_cents": payment.amount_cents,
                "taxable_income_cents": taxable_paid_by_payment[payment.id],
                "sales_tax_cents": payment.amount_cents - taxable_paid_by_payment[payment.id],
                "business_expenses_cents": fee_cents if worker_type == "w9" else 0,
                "cash_expenses_cents": fee_cents,
                "federal_withheld_cents": 0,
                "state_withheld_cents": 0,
                "local_withheld_cents": 0,
                "fica_withheld_cents": 0,
                "tax_contribution_cents": 0,
                "notes": payment.notes,
            }
        )

    manual_rows = session.scalars(
        select(EarningRecord)
        .where(EarningRecord.earned_at >= start, EarningRecord.earned_at <= end)
        .order_by(EarningRecord.earned_at, EarningRecord.id)
    ).all()
    for earning in manual_rows:
        rows.append(
            {
                "id": f"earning-{earning.id}",
                "source": "manual",
                "earned_at": earning.earned_at.isoformat(),
                "event_date": None,
                "description": earning.description,
                "reference": "",
                "tax_worker_type": earning.tax_worker_type,
                "gross_cents": earning.gross_cents,
                "taxable_income_cents": earning.gross_cents,
                "sales_tax_cents": 0,
                "business_expenses_cents": earning.business_expenses_cents,
                "cash_expenses_cents": earning.business_expenses_cents,
                "federal_withheld_cents": earning.federal_withheld_cents,
                "state_withheld_cents": earning.state_withheld_cents,
                "local_withheld_cents": earning.local_withheld_cents,
                "fica_withheld_cents": earning.fica_withheld_cents,
                "tax_contribution_cents": 0,
                "notes": earning.notes,
            }
        )
    return sorted(rows, key=lambda row: (row["earned_at"], row["id"]))


def _range_baseline(
    session: Session, start: date, profile: PhotographerProfile | None
) -> dict[str, int]:
    last_payment_date = session.scalar(
        select(func.max(Payment.paid_at)).where(Payment.paid_at < start)
    )
    last_manual_date = session.scalar(
        select(func.max(EarningRecord.earned_at)).where(EarningRecord.earned_at < start)
    )
    prior_dates = [value for value in (last_payment_date, last_manual_date) if value is not None]
    if not prior_dates:
        return {"taxable_income_cents": 0, "net_cents": 0}

    last_date = max(prior_dates)
    prior_records = _records(session, last_date, last_date, profile)
    if not prior_records:
        return {"taxable_income_cents": 0, "net_cents": 0}

    last_record = prior_records[-1]
    taxable_income = int(last_record["taxable_income_cents"])
    return {
        "taxable_income_cents": taxable_income,
        "net_cents": taxable_income - int(last_record["cash_expenses_cents"]),
    }


def _period_start(period: Period, today: date) -> date:
    days = {"last_month": 30, "three_months": 90, "six_months": 180, "year": 365}
    if period == "ytd":
        return date(today.year, 1, 1)
    return today - timedelta(days=days[period] - 1)


def _tax_records(
    session: Session, today: date, profile: PhotographerProfile | None
) -> list[dict[str, Any]]:
    return _records(session, date(today.year, 1, 1), today, profile)


@router.get("/states")
def get_states():
    return list_states()


@router.get("")
def get_earnings(
    period: Period = Query(default="six_months"),
    session: Session = Depends(get_session),
):
    today = date.today()
    start = _period_start(period, today)
    profile = _profile(session)
    rows = _records(session, start, today, profile)
    baseline = _range_baseline(session, start, profile)
    totals = {
        "gross_cents": sum(row["gross_cents"] for row in rows),
        "sales_tax_cents": sum(row["sales_tax_cents"] for row in rows),
        "expenses_cents": sum(row["cash_expenses_cents"] for row in rows),
        "net_cents": sum(row["taxable_income_cents"] - row["cash_expenses_cents"] for row in rows),
        "record_count": len(rows),
    }
    buckets: dict[str, dict[str, int | str]] = defaultdict(
        lambda: {"date": "", "label": "", "taxable_income_cents": 0, "net_cents": 0}
    )
    for row in rows:
        earned = date.fromisoformat(row["earned_at"])
        key = earned.isoformat()
        bucket = buckets[key]
        bucket["date"] = key
        bucket["label"] = f"{earned.day} {earned:%b}"
        bucket["taxable_income_cents"] = (
            int(bucket["taxable_income_cents"]) + row["taxable_income_cents"]
        )
        bucket["net_cents"] = (
            int(bucket["net_cents"]) + row["taxable_income_cents"] - row["cash_expenses_cents"]
        )

    timeline: list[dict[str, int | str]] = []
    cursor = start
    while cursor <= today:
        key = cursor.isoformat()
        timeline.append(
            buckets.get(key)
            or {
                "date": key,
                "label": f"{cursor.day} {cursor:%b}",
                "taxable_income_cents": 0,
                "net_cents": 0,
            }
        )
        cursor += timedelta(days=1)

    annual_records = _tax_records(session, today, profile)
    profile_ready = tax_profile_ready(profile)
    schedule_available = tax_schedule_available(today.year)
    tax_estimate = (
        calculate_tax_estimate(profile, annual_records)
        if profile_ready and schedule_available
        else None
    )
    if tax_estimate is not None:
        total_tax_cents = int(tax_estimate["total_tax_cents"])
        annual_by_id = {row["id"]: row for row in annual_records}
        for row in rows:
            if row["id"] in annual_by_id:
                tax_without_record = calculate_tax_estimate(
                    profile,
                    [candidate for candidate in annual_records if candidate["id"] != row["id"]],
                )
                row["tax_contribution_cents"] = total_tax_cents - int(
                    tax_without_record["total_tax_cents"]
                )
    return {
        "period": period,
        "from_date": start.isoformat(),
        "through_date": today.isoformat(),
        "baseline": baseline,
        "totals": totals,
        "timeline": timeline,
        "records": rows,
        "tax_estimate": tax_estimate,
        "tax_profile_ready": profile_ready,
        "tax_schedule_available": schedule_available,
    }


@router.post("", status_code=201)
def record_earning(payload: EarningsRecordInput, session: Session = Depends(get_session)):
    if payload.earned_at > date.today():
        raise HTTPException(422, "An earning date cannot be in the future")
    try:
        amounts = {
            "gross_cents": money_to_cents(payload.gross_amount, "gross income"),
            "business_expenses_cents": money_to_cents(
                payload.business_expenses, "business expenses"
            ),
            "federal_withheld_cents": money_to_cents(
                payload.federal_withheld, "federal taxes paid"
            ),
            "state_withheld_cents": money_to_cents(payload.state_withheld, "state taxes paid"),
            "local_withheld_cents": money_to_cents(payload.local_withheld, "local taxes paid"),
            "fica_withheld_cents": money_to_cents(
                payload.fica_withheld, "Social Security and Medicare paid"
            ),
        }
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc
    if amounts["gross_cents"] <= 0:
        raise HTTPException(422, "Gross income must be greater than zero")
    if payload.tax_worker_type == "w2" and amounts["business_expenses_cents"]:
        raise HTTPException(422, "Employee (W-2) earnings cannot include business expenses here")
    earning = EarningRecord(
        earned_at=payload.earned_at,
        description=payload.description,
        tax_worker_type=payload.tax_worker_type,
        notes=payload.notes,
        **amounts,
    )
    session.add(earning)
    session.commit()
    return {"id": earning.id, "earned_at": earning.earned_at.isoformat()}


@router.delete("/{earning_id}", status_code=204)
def delete_earning(earning_id: int, session: Session = Depends(get_session)) -> Response:
    earning = session.get(EarningRecord, earning_id)
    if earning is None:
        raise HTTPException(404, "Manual earning record not found")
    session.delete(earning)
    session.commit()
    return Response(status_code=204)


@router.post("/calculate")
def calculate_payment(payload: PaymentEstimateInput, session: Session = Depends(get_session)):
    profile = _profile(session)
    if not tax_schedule_available(date.today().year):
        raise HTTPException(
            409,
            f"Tax schedules for {TAX_YEAR} are bundled; update Contract Studio "
            "for the current tax year.",
        )
    if not tax_profile_ready(profile):
        raise HTTPException(409, "Complete tax type, state, and filing status in Settings first")
    try:
        amount_cents = money_to_cents(payload.amount, "payment amount")
        if amount_cents <= 0:
            raise ValueError("Payment amount must be greater than zero")
        sales_tax_cents = money_to_cents(payload.sales_tax_amount, "sales tax")
        if sales_tax_cents > amount_cents:
            raise ValueError("Sales tax cannot exceed the payment amount")
        fee_cents = calculate_payment_service_fee_cents(
            amount_cents, payload.service_fee_mode, payload.service_fee_value
        )
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc

    current = _tax_records(session, date.today(), profile)
    try:
        before = calculate_tax_estimate(profile, current)
        after = calculate_tax_estimate(
            profile,
            current,
            additional_payment={
                "gross_cents": amount_cents,
                "taxable_income_cents": amount_cents - sales_tax_cents,
                "service_fee_cents": fee_cents,
                "tax_worker_type": profile.tax_worker_type,
            },
        )
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    fed_income = max(
        int(after["federal_income_tax_cents"]) - int(before["federal_income_tax_cents"]), 0
    )
    self_employment = max(
        int(after["self_employment_tax_cents"]) - int(before["self_employment_tax_cents"]), 0
    )
    employee_fica = max(int(after["employee_fica_cents"]) - int(before["employee_fica_cents"]), 0)
    additional_medicare = max(
        int(after["additional_medicare_tax_cents"]) - int(before["additional_medicare_tax_cents"]),
        0,
    )
    state_income = max(
        int(after["state_income_tax_cents"]) - int(before["state_income_tax_cents"]), 0
    )
    local_income = max(
        int(after["local_income_tax_cents"]) - int(before["local_income_tax_cents"]), 0
    )
    mctmt = max(int(after["mctmt_tax_cents"]) - int(before["mctmt_tax_cents"]), 0)
    nyc_credit_effect = int(before["nyc_school_tax_credit_cents"]) - int(
        after["nyc_school_tax_credit_cents"]
    )
    reserve = (
        fed_income
        + self_employment
        + employee_fica
        + additional_medicare
        + state_income
        + local_income
        + mctmt
        + nyc_credit_effect
    )
    return {
        "gross_cents": amount_cents,
        "sales_tax_cents": sales_tax_cents,
        "service_fee_cents": fee_cents,
        "cash_after_fee_cents": amount_cents - fee_cents,
        "federal_income_tax_cents": fed_income,
        "self_employment_tax_cents": self_employment,
        "employee_fica_cents": employee_fica,
        "additional_medicare_tax_cents": additional_medicare,
        "state_income_tax_cents": state_income,
        "local_income_tax_cents": local_income,
        "local_income_tax_name": after["local_income_tax_name"],
        "local_income_tax_applicable": after["local_income_tax_applicable"],
        "mctmt_tax_cents": mctmt,
        "mctmt_applicable": after["mctmt_applicable"],
        "nyc_school_tax_credit_effect_cents": nyc_credit_effect,
        "tax_reserve_cents": reserve,
        "estimated_take_home_cents": amount_cents - sales_tax_cents - fee_cents - reserve,
        "tax_year": after["tax_year"],
        "tax_state_name": after["tax_state_name"],
        "tax_worker_type": after["tax_worker_type"],
        "filing_status": after["filing_status"],
    }
