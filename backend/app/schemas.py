"""Validated API contracts; monetary input is always represented as a decimal string."""

import re
from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

_US_TAX_STATES = {
    "AL",
    "AK",
    "AZ",
    "AR",
    "CA",
    "CO",
    "CT",
    "DE",
    "DC",
    "FL",
    "GA",
    "HI",
    "ID",
    "IL",
    "IN",
    "IA",
    "KS",
    "KY",
    "LA",
    "ME",
    "MD",
    "MA",
    "MI",
    "MN",
    "MS",
    "MO",
    "MT",
    "NE",
    "NV",
    "NH",
    "NJ",
    "NM",
    "NY",
    "NC",
    "ND",
    "OH",
    "OK",
    "OR",
    "PA",
    "RI",
    "SC",
    "SD",
    "TN",
    "TX",
    "UT",
    "VT",
    "VA",
    "WA",
    "WV",
    "WI",
    "WY",
}


class APIModel(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class ClearAllDataInput(APIModel):
    confirmation: Literal["CLEAR_ALL_DATA"]


class AgreementTemplateInput(APIModel):
    content: str = Field(min_length=1, max_length=1_048_576)


class AgreementTemplateOutput(APIModel):
    content: str
    template_version: str = Field(max_length=32)
    content_hash: str = Field(min_length=64, max_length=64)
    source: Literal["bundled", "custom"]
    updated_at: str | None = None


class ClientInput(APIModel):
    legal_name: str = Field(min_length=1, max_length=200)
    display_name: str | None = Field(default=None, max_length=200)
    mailing_address: str = Field(default="", max_length=4000)
    primary_contact_name: str = Field(default="", max_length=160)
    primary_contact_title: str = Field(default="", max_length=160)
    contact_email: str = Field(default="", max_length=254)
    contact_phone: str = Field(default="", max_length=80)
    notes: str = Field(default="", max_length=10000)

    @field_validator("contact_email")
    @classmethod
    def valid_optional_email(cls, value: str) -> str:
        if value and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("Enter a valid email address")
        return value


class LineItemInput(APIModel):
    description: str = Field(min_length=1, max_length=300)
    quantity: str = Field(default="1", max_length=24)
    unit: str = Field(default="service", max_length=40)
    unit_rate: str = Field(default="0", max_length=32)
    category: str = Field(default="service", max_length=80)


class ExpenseInput(LineItemInput):
    authorization_status: Literal["proposed", "approved", "rejected"] = "proposed"
    authorization_date: date | None = None
    authorization_reference: str = Field(default="", max_length=200)
    notes: str = Field(default="", max_length=2000)

    @field_validator("authorization_reference")
    @classmethod
    def trim_authorization_reference(cls, value: str) -> str:
        return value.strip()


class ExpenseAuthorizationInput(APIModel):
    authorization_status: Literal["proposed", "approved", "rejected"]
    authorization_date: date | None = None
    authorization_reference: str = Field(default="", max_length=200)
    notes: str = Field(default="", max_length=2000)


class BookingInput(APIModel):
    client_id: int = Field(gt=0)
    agreement_id: int | None = Field(default=None, gt=0)
    event_name: str = Field(min_length=1, max_length=200)
    event_type: str = Field(default="", max_length=120)
    event_date: date
    venue: str = Field(default="", max_length=200)
    venue_address: str = Field(default="", max_length=4000)
    coverage_start: str = Field(default="09:00", max_length=20)
    coverage_end: str = Field(default="15:00", max_length=20)
    coverage_hours: str = Field(default="6", max_length=24)
    scope: str = Field(default="", max_length=10000)
    delivery_method: str = Field(default="Online gallery", max_length=100)
    delivery_deadline: str = Field(default="", max_length=120)
    special_deliverables: str = Field(default="", max_length=5000)
    guaranteed_image_count: int | None = Field(default=None, ge=0, le=100000)
    overtime_rate: str = Field(default="150.00", max_length=32)
    payment_terms_days: int = Field(default=15, ge=0, le=365)
    exceptions: str = Field(default="", max_length=5000)
    line_items: list[LineItemInput] = Field(default_factory=list, max_length=100)
    additional_expenses: list[ExpenseInput] = Field(default_factory=list, max_length=100)

    @field_validator("coverage_hours")
    @classmethod
    def valid_coverage_hours(cls, value: str) -> str:
        from decimal import Decimal, InvalidOperation

        try:
            hours = Decimal(value)
        except InvalidOperation as exc:
            raise ValueError("Coverage hours must be a positive decimal value") from exc
        if not hours.is_finite() or hours <= 0:
            raise ValueError("Coverage hours must be a positive decimal value")
        return value

    @field_validator("coverage_start", "coverage_end")
    @classmethod
    def valid_coverage_time(cls, value: str) -> str:
        from datetime import time

        try:
            time.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("Coverage time must use HH:MM format") from exc
        return value

    @field_validator("exceptions")
    @classmethod
    def identify_exception_section(cls, value: str) -> str:
        if value and value.casefold() not in {"none", "no exceptions"}:
            if not re.search(r"(?:section|§)\s*(?:[1-9]|1[0-6])(?:\.\d+)?", value, re.IGNORECASE):
                raise ValueError(
                    "Identify the affected Master Agreement section for each exception"
                )
        return value


class BookingAcceptInput(APIModel):
    accepted_date: date
    acceptance_reference: str = Field(default="", max_length=200)


class AmendmentInput(APIModel):
    change_summary: str = Field(min_length=1, max_length=4000)
    changes: dict[str, object]
    written_acceptance_date: date | None = None
    acceptance_reference: str = Field(default="", max_length=200)
    accepted: bool = False


class InvoiceInput(APIModel):
    booking_id: int = Field(gt=0)
    invoice_date: date
    due_date: date
    tax_mode: Literal["none", "rate", "manual"] = "none"
    tax_rate: str = "0"
    manual_tax: str = "0"
    notes: str = Field(default="", max_length=5000)
    line_items: list["InvoiceLineInput"] = Field(default_factory=list, max_length=100)


class InvoiceLineInput(APIModel):
    source_booking_line_item_id: int | None = Field(default=None, gt=0)
    source_expense_id: int | None = Field(default=None, gt=0)
    description: str = Field(min_length=1, max_length=300)
    quantity: str = Field(min_length=1, max_length=24)
    unit: str = Field(default="service", max_length=40)
    unit_rate: str = Field(min_length=1, max_length=32)

    @model_validator(mode="after")
    def require_one_source(self):
        if (self.source_booking_line_item_id is None) == (self.source_expense_id is None):
            raise ValueError(
                "Each invoice line must refer to exactly one booking item or approved expense"
            )
        return self


class PaymentInput(APIModel):
    paid_at: date
    amount: str = Field(min_length=1, max_length=32)
    method: str = Field(default="", max_length=80)
    reference: str = Field(default="", max_length=200)
    notes: str = Field(default="", max_length=2000)
    service_fee_mode: Literal["none", "fixed", "percentage"] = "none"
    service_fee_value: str = Field(default="0", max_length=32)


class EarningsRecordInput(APIModel):
    earned_at: date
    description: str = Field(min_length=1, max_length=200)
    tax_worker_type: Literal["w9", "w2"]
    gross_amount: str = Field(min_length=1, max_length=32)
    business_expenses: str = Field(default="0", max_length=32)
    federal_withheld: str = Field(default="0", max_length=32)
    state_withheld: str = Field(default="0", max_length=32)
    local_withheld: str = Field(default="0", max_length=32)
    fica_withheld: str = Field(default="0", max_length=32)
    notes: str = Field(default="", max_length=2000)


class PaymentEstimateInput(APIModel):
    amount: str = Field(min_length=1, max_length=32)
    sales_tax_amount: str = Field(default="0", max_length=32)
    service_fee_mode: Literal["none", "fixed", "percentage"] = "none"
    service_fee_value: str = Field(default="0", max_length=32)


class ProfileInput(APIModel):
    legal_name: str = Field(default="", max_length=200)
    business_name: str | None = Field(default=None, max_length=200)
    mailing_address: str = Field(default="", max_length=4000)
    email: str = Field(default="", max_length=254)
    phone: str = Field(default="", max_length=80)
    payment_instructions: str = Field(default="", max_length=4000)
    default_payment_terms_days: int | None = Field(default=None, ge=0, le=365)
    currency: Literal["USD"] = "USD"
    default_photography_rate: str | None = Field(default=None, max_length=32)
    default_overtime_rate: str | None = Field(default=None, max_length=32)
    default_delivery_method: str | None = Field(default=None, max_length=80)
    default_delivery_deadline: str | None = Field(default=None, max_length=120)
    tax_worker_type: Literal["w9", "w2"] | None = None
    tax_state: str | None = Field(default=None, min_length=2, max_length=2)
    tax_locality: Literal["none", "nyc", "yonkers"] | None = None
    tax_mctd_zone: Literal["none", "zone1", "zone2"] | None = None
    tax_filing_status: (
        Literal[
            "single",
            "married_joint",
            "married_separate",
            "head_of_household",
            "qualifying_surviving_spouse",
        ]
        | None
    ) = None
    tax_dependents: int = Field(default=0, ge=0, le=20)
    tax_claimed_as_dependent: bool = False
    tax_other_annual_income: str | None = Field(default=None, max_length=32)
    tax_other_social_security_wages: str | None = Field(default=None, max_length=32)
    tax_other_federal_withheld: str | None = Field(default=None, max_length=32)
    tax_other_state_withheld: str | None = Field(default=None, max_length=32)
    tax_other_local_withheld: str | None = Field(default=None, max_length=32)
    tax_other_fica_withheld: str | None = Field(default=None, max_length=32)

    @field_validator("email")
    @classmethod
    def valid_optional_email(cls, value: str) -> str:
        if value and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("Enter a valid email address")
        return value

    @field_validator(
        "business_name", "default_delivery_method", "default_delivery_deadline", mode="before"
    )
    @classmethod
    def blank_optional_text_is_unset(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip() or None
        return value

    @field_validator("default_payment_terms_days", mode="before")
    @classmethod
    def blank_optional_days_is_unset(cls, value: object) -> object:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("default_photography_rate", "default_overtime_rate", mode="before")
    @classmethod
    def blank_optional_rate_is_unset(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip() or None
        return value

    @field_validator("tax_state", mode="before")
    @classmethod
    def normalize_tax_state(cls, value: object) -> object:
        if value is None:
            return None
        if isinstance(value, str):
            normalized = value.strip().upper()
            if normalized and normalized not in _US_TAX_STATES:
                raise ValueError("Choose a valid U.S. state or District of Columbia")
            return normalized or None
        return value

    @field_validator(
        "tax_other_annual_income",
        "tax_other_social_security_wages",
        "tax_other_federal_withheld",
        "tax_other_state_withheld",
        "tax_other_local_withheld",
        "tax_other_fica_withheld",
        mode="before",
    )
    @classmethod
    def blank_optional_tax_amount_is_unset(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip() or None
        return value

    @model_validator(mode="after")
    def require_new_york_local_tax_choices(self):
        if self.tax_state == "NY" and self.tax_locality is None:
            raise ValueError("Choose NYC, Yonkers, or another New York locality")
        if self.tax_state == "NY" and self.tax_worker_type == "w9" and self.tax_mctd_zone is None:
            raise ValueError("Choose the MCTD zone for self-employment income, or choose none")
        return self


class AgreementInput(APIModel):
    client_id: int = Field(gt=0)


class AgreementFinalizeInput(APIModel):
    signed_date: date
    evidence_reference: str = Field(min_length=1, max_length=200)


InvoiceInput.model_rebuild()


class DocumentRequest(APIModel):
    document_type: Literal["agreement", "booking_confirmation", "invoice"]
    entity_id: int = Field(gt=0)
