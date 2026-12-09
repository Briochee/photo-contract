"""Settings API regressions for empty and incomplete photographer profiles."""


def test_settings_load_without_existing_profile_returns_optional_defaults(client) -> None:
    response = client.get("/api/settings")

    assert response.status_code == 200
    profile = response.json()["profile"]
    assert profile["business_name"] is None
    assert profile["default_payment_terms_days"] is None
    assert profile["default_photography_rate"] is None
    assert profile["default_overtime_rate"] is None
    assert profile["default_delivery_method"] is None
    assert profile["default_delivery_deadline"] is None
    assert profile["tax_worker_type"] is None
    assert profile["tax_state"] is None
    assert profile["tax_filing_status"] is None
    assert profile["tax_other_annual_income"] is None


def test_profile_saves_without_optional_company_or_defaults(client) -> None:
    response = client.patch(
        "/api/settings",
        json={
            "legal_name": "Riley Photographer",
            "business_name": "",
        },
    )

    assert response.status_code == 200
    profile = response.json()["profile"]
    assert profile["legal_name"] == "Riley Photographer"
    assert profile["business_name"] is None
    assert profile["default_payment_terms_days"] is None
    assert profile["default_photography_rate"] is None
    assert profile["default_overtime_rate"] is None
    assert profile["default_delivery_method"] is None
    assert profile["default_delivery_deadline"] is None
    assert profile["tax_worker_type"] is None
    assert profile["tax_state"] is None


def test_profile_saves_tax_status_and_state_assumptions(client) -> None:
    response = client.patch(
        "/api/settings",
        json={
            "legal_name": "Riley Photographer",
            "tax_worker_type": "w9",
            "tax_state": "ny",
            "tax_filing_status": "single",
            "tax_other_annual_income": "12500.25",
            "tax_other_social_security_wages": "10000",
        },
    )

    assert response.status_code == 200
    profile = response.json()["profile"]
    assert profile["tax_worker_type"] == "w9"
    assert profile["tax_state"] == "NY"
    assert profile["tax_filing_status"] == "single"
    assert profile["tax_other_annual_income"] == "12500.25"
    assert profile["tax_other_social_security_wages"] == "10000.00"

    invalid = client.patch("/api/settings", json={"tax_state": "XX"})
    assert invalid.status_code == 422

    persisted = client.get("/api/settings")
    assert persisted.status_code == 200
    assert persisted.json()["profile"] == profile
