"""Earnings API coverage for manual records, period summaries, and payment estimates."""

from datetime import date, timedelta


def _configure_profile(client) -> None:
    response = client.patch(
        "/api/settings",
        json={
            "legal_name": "Avery Photographer",
            "tax_worker_type": "w9",
            "tax_state": "NY",
            "tax_locality": "none",
            "tax_mctd_zone": "none",
            "tax_filing_status": "single",
        },
    )
    assert response.status_code == 200


def test_manual_earning_appears_in_ytd_and_payment_calculator(client) -> None:
    _configure_profile(client)
    created = client.post(
        "/api/earnings",
        json={
            "earned_at": date.today().isoformat(),
            "description": "Portrait session paid outside invoice",
            "tax_worker_type": "w9",
            "gross_amount": "1000.00",
            "business_expenses": "100.00",
            "federal_withheld": "50.00",
            "state_withheld": "20.00",
            "local_withheld": "5.00",
            "fica_withheld": "0",
        },
    )

    assert created.status_code == 201
    summary = client.get("/api/earnings?period=ytd").json()
    assert summary["totals"] == {
        "gross_cents": 100_000,
        "sales_tax_cents": 0,
        "expenses_cents": 10_000,
        "net_cents": 90_000,
        "record_count": 1,
    }
    assert summary["tax_profile_ready"] is True
    assert summary["tax_schedule_available"] is True
    assert summary["tax_estimate"]["self_employment_tax_cents"] > 0
    assert summary["tax_estimate"]["local_withheld_cents"] == 500

    calculation = client.post(
        "/api/earnings/calculate",
        json={"amount": "500", "service_fee_mode": "percentage", "service_fee_value": "3"},
    )
    assert calculation.status_code == 200
    result = calculation.json()
    assert result["gross_cents"] == 50_000
    assert result["service_fee_cents"] == 1_500
    assert result["cash_after_fee_cents"] == 48_500
    assert result["tax_reserve_cents"] > 0
    assert result["estimated_take_home_cents"] == 48_500 - result["tax_reserve_cents"]

    deleted = client.delete(f"/api/earnings/{created.json()['id']}")
    assert deleted.status_code == 204
    assert client.get("/api/earnings?period=ytd").json()["totals"]["record_count"] == 0


def test_payment_calculator_requires_tax_profile(client) -> None:
    response = client.post(
        "/api/earnings/calculate",
        json={"amount": "250", "service_fee_mode": "none", "service_fee_value": "0"},
    )

    assert response.status_code == 409
    assert "Settings" in response.json()["detail"]


def test_payment_calculator_includes_new_york_city_and_mctmt_tax(client) -> None:
    response = client.patch(
        "/api/settings",
        json={
            "legal_name": "Avery Photographer",
            "tax_worker_type": "w9",
            "tax_state": "NY",
            "tax_locality": "nyc",
            "tax_mctd_zone": "zone1",
            "tax_filing_status": "single",
        },
    )
    assert response.status_code == 200

    calculated = client.post(
        "/api/earnings/calculate",
        json={"amount": "250000", "service_fee_mode": "none", "service_fee_value": "0"},
    )

    assert calculated.status_code == 200
    result = calculated.json()
    assert result["local_income_tax_cents"] > 0
    assert result["local_income_tax_name"] == "New York City resident income tax"
    assert result["local_income_tax_applicable"] is True
    assert result["mctmt_applicable"] is True
    assert result["mctmt_tax_cents"] > 0
    assert result["tax_reserve_cents"] == sum(
        result[key]
        for key in (
            "federal_income_tax_cents",
            "self_employment_tax_cents",
            "employee_fica_cents",
            "additional_medicare_tax_cents",
            "state_income_tax_cents",
            "local_income_tax_cents",
            "mctmt_tax_cents",
            "nyc_school_tax_credit_effect_cents",
        )
    )


def test_invoice_payment_is_counted_once_and_sales_tax_is_not_income(client) -> None:
    _configure_profile(client)
    client_response = client.post("/api/clients", json={"legal_name": "Tax Test Client"})
    assert client_response.status_code == 201
    client_id = client_response.json()["id"]
    booking_response = client.post(
        "/api/bookings",
        json={
            "client_id": client_id,
            "event_name": "Portrait session",
            "event_date": (date.today() + timedelta(days=10)).isoformat(),
            "line_items": [
                {
                    "description": "Photography fee",
                    "quantity": "1",
                    "unit": "session",
                    "unit_rate": "1000.00",
                }
            ],
        },
    )
    assert booking_response.status_code == 201
    booking = booking_response.json()
    invoice_response = client.post(
        "/api/invoices",
        json={
            "booking_id": booking["id"],
            "invoice_date": date.today().isoformat(),
            "due_date": (date.today() + timedelta(days=15)).isoformat(),
            "tax_mode": "rate",
            "tax_rate": "10",
            "manual_tax": "0",
            "notes": "",
            "line_items": [
                {
                    "source_booking_line_item_id": booking["line_items"][0]["id"],
                    "source_expense_id": None,
                    "description": "Photography fee",
                    "quantity": "1",
                    "unit": "session",
                    "unit_rate": "1000.00",
                }
            ],
        },
    )
    assert invoice_response.status_code == 201
    invoice = invoice_response.json()
    issued = client.post(f"/api/invoices/{invoice['id']}/issue")
    assert issued.status_code == 200
    payment = client.post(
        f"/api/invoices/{invoice['id']}/payments",
        json={
            "paid_at": date.today().isoformat(),
            "amount": "1100.00",
            "method": "ACH",
            "reference": "receipt-1",
            "notes": "",
            "service_fee_mode": "none",
            "service_fee_value": "0",
        },
    )
    assert payment.status_code == 201

    summary = client.get("/api/earnings?period=ytd").json()
    assert summary["totals"]["record_count"] == 1
    assert summary["totals"]["gross_cents"] == 110_000
    assert summary["totals"]["sales_tax_cents"] == 10_000
    assert summary["totals"]["net_cents"] == 100_000
    assert summary["timeline"][-1]["taxable_income_cents"] == 100_000
    assert summary["tax_estimate"]["recorded_net_business_income_cents"] == 100_000
    assert summary["records"][0]["tax_worker_type"] == "w9"
    assert summary["records"][0]["event_date"] == booking["event_date"]
    assert summary["records"][0]["tax_contribution_cents"] > 0


def test_w2_records_reject_business_expenses(client) -> None:
    response = client.post(
        "/api/earnings",
        json={
            "earned_at": date.today().isoformat(),
            "description": "Payroll",
            "tax_worker_type": "w2",
            "gross_amount": "100",
            "business_expenses": "1",
        },
    )

    assert response.status_code == 422
    assert "W-2" in response.json()["detail"]


def test_tax_state_endpoint_returns_state_and_dc_choices(client) -> None:
    response = client.get("/api/earnings/states")

    assert response.status_code == 200
    assert len(response.json()) == 51
    assert any(row["code"] == "NY" and row["wage_income_tax"] for row in response.json())
    assert any(row["code"] == "TX" and not row["wage_income_tax"] for row in response.json())
