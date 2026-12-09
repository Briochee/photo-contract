"""Add recorded earnings and tax estimation settings.

Revision ID: 0005_earnings_and_tax_profile
Revises: 0004_payment_service_fees
Create Date: 2026-12-08
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005_earnings_and_tax_profile"
down_revision: str | Sequence[str] | None = "0004_payment_service_fees"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add nullable profile assumptions and preserve tax class on each payment record."""
    for name, column_type in (
        ("tax_worker_type", sa.String(length=8)),
        ("tax_state", sa.String(length=2)),
        ("tax_filing_status", sa.String(length=32)),
        ("tax_other_annual_income_cents", sa.Integer()),
        ("tax_other_social_security_wages_cents", sa.Integer()),
        ("tax_other_federal_withheld_cents", sa.Integer()),
        ("tax_other_state_withheld_cents", sa.Integer()),
        ("tax_other_fica_withheld_cents", sa.Integer()),
    ):
        existing = {
            column["name"]
            for column in sa.inspect(op.get_bind()).get_columns("photographer_profiles")
        }
        if name not in existing:
            op.add_column("photographer_profiles", sa.Column(name, column_type, nullable=True))

    payment_columns = {
        column["name"] for column in sa.inspect(op.get_bind()).get_columns("payments")
    }
    if "tax_worker_type" not in payment_columns:
        op.add_column("payments", sa.Column("tax_worker_type", sa.String(length=8), nullable=True))

    if "earning_records" not in sa.inspect(op.get_bind()).get_table_names():
        op.create_table(
            "earning_records",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("earned_at", sa.Date(), nullable=False),
            sa.Column("description", sa.String(length=200), nullable=False),
            sa.Column("tax_worker_type", sa.String(length=8), nullable=False),
            sa.Column("gross_cents", sa.Integer(), nullable=False),
            sa.Column("business_expenses_cents", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("federal_withheld_cents", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("state_withheld_cents", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("fica_withheld_cents", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("notes", sa.Text(), nullable=False, server_default=""),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.CheckConstraint("gross_cents > 0", name="ck_earning_record_gross_positive"),
            sa.CheckConstraint(
                "business_expenses_cents >= 0", name="ck_earning_record_expenses_nonnegative"
            ),
            sa.CheckConstraint(
                "federal_withheld_cents >= 0", name="ck_earning_record_federal_nonnegative"
            ),
            sa.CheckConstraint(
                "state_withheld_cents >= 0", name="ck_earning_record_state_nonnegative"
            ),
            sa.CheckConstraint(
                "fica_withheld_cents >= 0", name="ck_earning_record_fica_nonnegative"
            ),
            sa.CheckConstraint(
                "tax_worker_type IN ('w9', 'w2')", name="ck_earning_record_tax_type"
            ),
        )
        op.create_index("ix_earning_records_earned_at", "earning_records", ["earned_at"])


def downgrade() -> None:
    """Remove earnings and tax profile additions."""
    if "earning_records" in sa.inspect(op.get_bind()).get_table_names():
        op.drop_index("ix_earning_records_earned_at", table_name="earning_records")
        op.drop_table("earning_records")
    for table, columns in (
        ("payments", ("tax_worker_type",)),
        (
            "photographer_profiles",
            (
                "tax_other_fica_withheld_cents",
                "tax_other_state_withheld_cents",
                "tax_other_federal_withheld_cents",
                "tax_other_social_security_wages_cents",
                "tax_other_annual_income_cents",
                "tax_filing_status",
                "tax_state",
                "tax_worker_type",
            ),
        ),
    ):
        existing = {column["name"] for column in sa.inspect(op.get_bind()).get_columns(table)}
        for name in columns:
            if name in existing:
                op.drop_column(table, name)
