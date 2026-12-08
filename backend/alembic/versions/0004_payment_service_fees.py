"""Store processor fees on invoice payments.

Revision ID: 0004_payment_service_fees
Revises: 0003_optional_document_client
Create Date: 2026-12-08
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_payment_service_fees"
down_revision: str | Sequence[str] | None = "0003_optional_document_client"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add missing fee details while preserving existing and partially migrated payment rows."""
    existing = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("payments")}
    columns = (
        sa.Column("service_fee_mode", sa.String(length=12), server_default="none", nullable=False),
        sa.Column("service_fee_value", sa.String(length=32), server_default="0", nullable=False),
        sa.Column("service_fee_cents", sa.Integer(), server_default="0", nullable=False),
    )
    for column in columns:
        if column.name not in existing:
            op.add_column("payments", column)
            existing.add(column.name)


def downgrade() -> None:
    """Remove payment fee details if rolling back before fees are relied upon."""
    existing = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("payments")}
    for column in ("service_fee_cents", "service_fee_value", "service_fee_mode"):
        if column in existing:
            op.drop_column("payments", column)
