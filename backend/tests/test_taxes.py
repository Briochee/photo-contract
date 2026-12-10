"""Regression coverage for the bundled progressive tax estimates."""

from backend.app.models import PhotographerProfile
from backend.app.services.taxes import (
    calculate_tax_estimate,
    list_states,
    tax_schedule_available,
)


def _profile(**overrides) -> PhotographerProfile:
    values = {
        "tax_worker_type": "w9",
        "tax_state": "NY",
        "tax_locality": "none",
        "tax_mctd_zone": "none",
        "tax_filing_status": "single",
    }
    values.update(overrides)
    return PhotographerProfile(**values)


def test_w9_estimate_calculates_self_employment_tax_and_uses_state_schedule() -> None:
    estimate = calculate_tax_estimate(
        _profile(),
        [
            {
                "tax_worker_type": "w9",
                "gross_cents": 10_000_000,
                "business_expenses_cents": 0,
            }
        ],
    )

    assert estimate["self_employment_tax_cents"] == 1_412_955
    assert estimate["state_income_tax_cents"] > 0
    assert estimate["tax_state_name"] == "New York"
    assert estimate["local_income_tax_cents"] == 0
    assert estimate["local_income_tax_applicable"] is False


def test_new_york_city_estimate_includes_local_tax_and_school_credit() -> None:
    estimate = calculate_tax_estimate(
        _profile(tax_locality="nyc"),
        [{"tax_worker_type": "w9", "gross_cents": 10_000_000, "business_expenses_cents": 0}],
    )

    assert estimate["state_income_tax_cents"] > 0
    assert estimate["local_income_tax_cents"] > 0
    assert estimate["local_income_tax_name"] == "New York City resident income tax"
    assert estimate["local_income_tax_applicable"] is True
    assert estimate["nyc_school_tax_credit_cents"] > 0
    assert estimate["total_tax_cents"] == max(
        sum(
        estimate[key]
        for key in (
            "federal_income_tax_cents",
            "self_employment_tax_cents",
            "additional_medicare_tax_cents",
            "state_income_tax_cents",
            "local_income_tax_cents",
            "mctmt_tax_cents",
        )
        )
        - estimate["nyc_school_tax_credit_cents"],
        0,
    )
    assert estimate["state_income_tax_cents"] > estimate["nyc_school_tax_credit_cents"]


def test_nyc_school_credits_are_not_estimated_when_another_filer_can_claim_you() -> None:
    estimate = calculate_tax_estimate(
        _profile(tax_locality="nyc", tax_claimed_as_dependent=True),
        [{"tax_worker_type": "w2", "gross_cents": 10_000_000}],
    )

    assert estimate["nyc_school_tax_credit_cents"] == 0


def test_nyc_rate_reduction_credit_uses_city_taxable_income_limit() -> None:
    estimate = calculate_tax_estimate(
        _profile(tax_locality="nyc", tax_worker_type="w2"),
        [{"tax_worker_type": "w2", "gross_cents": 50_400_000}],
    )

    assert estimate["nyc_school_tax_credit_cents"] > 0


def test_yonkers_and_mctmt_estimates_are_separate_from_state_and_federal_tax() -> None:
    estimate = calculate_tax_estimate(
        _profile(tax_locality="yonkers", tax_mctd_zone="zone1"),
        [{"tax_worker_type": "w9", "gross_cents": 25_000_000, "business_expenses_cents": 0}],
    )

    assert estimate["local_income_tax_name"] == "Yonkers resident tax surcharge"
    assert estimate["local_income_tax_applicable"] is True
    assert estimate["local_income_tax_cents"] > 0
    assert estimate["mctmt_tax_cents"] > 0
    assert estimate["total_tax_cents"] > estimate["local_income_tax_cents"]


def test_w9_social_security_component_respects_other_w2_wages() -> None:
    profile = _profile(tax_other_social_security_wages_cents=18_450_000)
    estimate = calculate_tax_estimate(
        profile,
        [
            {
                "tax_worker_type": "w9",
                "gross_cents": 10_000_000,
                "business_expenses_cents": 0,
            }
        ],
    )

    assert estimate["self_employment_tax_cents"] == 267_815
    assert estimate["additional_medicare_tax_cents"] == 69_165


def test_w9_self_employment_threshold_uses_net_earnings_after_adjustment() -> None:
    below_threshold = calculate_tax_estimate(
        _profile(),
        [{"tax_worker_type": "w9", "gross_cents": 43_313, "business_expenses_cents": 0}],
    )
    above_threshold = calculate_tax_estimate(
        _profile(),
        [{"tax_worker_type": "w9", "gross_cents": 43_314, "business_expenses_cents": 0}],
    )

    assert below_threshold["self_employment_tax_cents"] == 0
    assert above_threshold["self_employment_tax_cents"] > 0


def test_w2_fica_and_no_income_tax_state_are_separated() -> None:
    estimate = calculate_tax_estimate(
        _profile(tax_worker_type="w2", tax_state="TX"),
        [
            {
                "tax_worker_type": "w2",
                "gross_cents": 10_000_000,
                "business_expenses_cents": 0,
            }
        ],
    )

    assert estimate["employee_fica_cents"] == 765_000
    assert estimate["self_employment_tax_cents"] == 0
    assert estimate["state_income_tax_cents"] == 0


def test_state_tax_uses_federal_standard_deduction_where_required() -> None:
    estimate = calculate_tax_estimate(
        _profile(tax_worker_type="w2", tax_state="CO"),
        [{"tax_worker_type": "w2", "gross_cents": 10_000_000}],
    )

    assert estimate["state_income_tax_cents"] == 369_160


def test_utah_uses_2026_rate_taxable_income_and_taxpayer_credit() -> None:
    estimate = calculate_tax_estimate(
        _profile(tax_worker_type="w2", tax_state="UT"),
        [{"tax_worker_type": "w2", "gross_cents": 10_000_000}],
    )

    assert estimate["state_income_tax_cents"] == 373_355


def test_state_schedule_contains_all_states_and_dc() -> None:
    states = list_states()

    assert len(states) == 51
    assert any(state["code"] == "DC" for state in states)


def test_estimator_does_not_reuse_2026_rates_for_a_later_year() -> None:
    assert tax_schedule_available(2026) is True
    assert tax_schedule_available(2027) is False
