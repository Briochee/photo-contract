"""Add New York local tax selections, eligibility inputs, and withholding amounts.

Revision ID: 0006_new_york_local_tax_inputs
Revises: 0005_earnings_and_tax_profile
Create Date: 2026-12-09
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006_new_york_local_tax_inputs"
down_revision: str | Sequence[str] | None = "0005_earnings_and_tax_profile"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _add_column_if_missing(table: str, column: sa.Column) -> None:
    existing = {item["name"] for item in sa.inspect(op.get_bind()).get_columns(table)}
    if column.name not in existing:
        op.add_column(table, column)


def upgrade() -> None:
    """Persist local-tax choices and local withholding for existing profiles and records."""
    _add_column_if_missing("photographer_profiles", sa.Column("tax_locality", sa.String(16)))
    _add_column_if_missing("photographer_profiles", sa.Column("tax_mctd_zone", sa.String(8)))
    _add_column_if_missing(
        "photographer_profiles",
        sa.Column("tax_dependents", sa.Integer(), nullable=False, server_default="0"),
    )
    _add_column_if_missing(
        "photographer_profiles",
        sa.Column(
            "tax_claimed_as_dependent",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    _add_column_if_missing(
        "photographer_profiles", sa.Column("tax_other_local_withheld_cents", sa.Integer())
    )
    _add_column_if_missing(
        "earning_records",
        sa.Column("local_withheld_cents", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    """Remove the added local-tax fields."""
    for table, columns in (
        (
            "earning_records",
            ("local_withheld_cents",),
        ),
        (
            "photographer_profiles",
            (
                "tax_other_local_withheld_cents",
                "tax_dependents",
                "tax_claimed_as_dependent",
                "tax_mctd_zone",
                "tax_locality",
            ),
        ),
    ):
        existing = {column["name"] for column in sa.inspect(op.get_bind()).get_columns(table)}
        for name in columns:
            if name in existing:
                op.drop_column(table, name)
