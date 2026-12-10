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
    assert profile["tax_locality"] is None
    assert profile["tax_mctd_zone"] is None
    assert profile["tax_dependents"] == 0
    assert profile["tax_claimed_as_dependent"] is False
    assert profile["tax_other_local_withheld"] is None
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
            "tax_locality": "nyc",
            "tax_mctd_zone": "zone1",
            "tax_filing_status": "single",
            "tax_dependents": 1,
            "tax_claimed_as_dependent": True,
            "tax_other_annual_income": "12500.25",
            "tax_other_social_security_wages": "10000",
            "tax_other_local_withheld": "250.50",
        },
    )

    assert response.status_code == 200
    profile = response.json()["profile"]
    assert profile["tax_worker_type"] == "w9"
    assert profile["tax_state"] == "NY"
    assert profile["tax_locality"] == "nyc"
    assert profile["tax_mctd_zone"] == "zone1"
    assert profile["tax_filing_status"] == "single"
    assert profile["tax_dependents"] == 1
    assert profile["tax_claimed_as_dependent"] is True
    assert profile["tax_other_annual_income"] == "12500.25"
    assert profile["tax_other_social_security_wages"] == "10000.00"
    assert profile["tax_other_local_withheld"] == "250.50"

    invalid = client.patch("/api/settings", json={"tax_state": "XX"})
    assert invalid.status_code == 422
    missing_local_inputs = client.patch(
        "/api/settings",
        json={"legal_name": "Riley Photographer", "tax_state": "NY", "tax_worker_type": "w9"},
    )
    assert missing_local_inputs.status_code == 422

    persisted = client.get("/api/settings")
    assert persisted.status_code == 200
    assert persisted.json()["profile"] == profile
