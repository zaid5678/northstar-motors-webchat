"""The upsell engine: code picks, prices and words the offer (D-044).

The model never chooses an offer. These tests pin scenarios A-G from the upselling brief and the
target exchange in the response quality bar.
"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from northstar_webchat.upsell.catalogue import Catalogue, Offer, default_catalogue
from northstar_webchat.upsell.engine import (
    UpsellContext,
    price_breakdown,
    recommend,
    render_more,
)
from northstar_webchat.upsell.signals import safety_concern

# Live prices exactly as the seeded platform publishes them (pence; None is price on request).
PLATFORM = {
    "interim-service": ("Interim service", 18900),
    "full-service": ("Full service", 32900),
    "mot": ("MOT", 5499),
    "service-and-mot": ("Service and MOT", 36900),
    "diagnostic": ("Diagnostic inspection", 12900),
    "brake-inspection": ("Brake inspection", 7900),
    "tyre-fitting": ("Tyre fitting", None),
    "recall": ("Manufacturer recall", 0),
}


def ctx(base: str | None, **kw: object) -> UpsellContext:
    return UpsellContext(base=base, **kw)  # type: ignore[arg-type]


def test_scenario_a_mot_gets_an_optional_interim_service_offer() -> None:
    rec = recommend(ctx("mot", vehicle="Ford Focus"), default_catalogue(), PLATFORM)
    assert rec is not None
    assert rec.offer.id == "interim-service"
    assert rec.price_pence == 18900
    assert rec.text == (
        "Of course, I can book an MOT for your Ford Focus. While it's with us, we could also do an "
        "interim service (oil and filter change and general checks) in the same visit, so you'd "
        "only make one trip. It's optional. Interim service is from £189."
    )


def test_offer_without_a_vehicle_still_reads_naturally() -> None:
    rec = recommend(ctx("mot"), default_catalogue(), PLATFORM)
    assert rec is not None
    assert rec.text.startswith("Of course, I can book an MOT for your car. ")


def test_scenario_b_a_declined_offer_is_never_repeated() -> None:
    assert recommend(ctx("mot", declined=frozenset({"interim-service"})), default_catalogue(), PLATFORM) is None


def test_after_any_decline_no_other_offer_is_made() -> None:
    # A customer who said no once is not sold to again in that conversation.
    assert recommend(ctx("tyre-fitting", declined=frozenset({"interim-service"})), default_catalogue(), PLATFORM) is None


def test_an_offer_already_shown_or_accepted_is_not_shown_again() -> None:
    cat = default_catalogue()
    assert recommend(ctx("mot", offered=frozenset({"interim-service"})), cat, PLATFORM) is None
    assert recommend(ctx("mot", accepted=frozenset({"interim-service"})), cat, PLATFORM) is None


def test_scenario_c_recent_service_suppresses_any_service_offer() -> None:
    rec = recommend(ctx("mot", already_done=frozenset({"full-service"})), default_catalogue(), PLATFORM)
    assert rec is None


def test_a_service_already_requested_is_not_offered() -> None:
    # Service and MOT already includes a service; offering an interim on top would be wrong.
    assert recommend(ctx("service-and-mot"), default_catalogue(), PLATFORM) is None
    assert recommend(ctx("mot", requested=frozenset({"interim-service"})), default_catalogue(), PLATFORM) is None


def test_scenario_d_tyres_get_one_relevant_offer_not_a_list() -> None:
    rec = recommend(ctx("tyre-fitting", vehicle="Kia Sportage"), default_catalogue(), PLATFORM)
    assert rec is not None
    assert rec.offer.id == "wheel-alignment"
    assert rec.text.count("£") == 1
    assert "It's optional." in rec.text
    assert "tyre fitting for your Kia Sportage" in rec.text


def test_the_highest_scoring_offer_wins() -> None:
    cat = default_catalogue()
    extra = Offer.model_validate(
        cat.offers[0].model_dump() | {"id": "tyre-check", "name": "Tyre pressure check", "phrase": "a tyre pressure check",
                "platform_service": None, "price_pence": 500, "priority": 1,
                "triggers": [{"service": "tyre-fitting", "weight": 0.5}]}
    )
    cat = Catalogue(offers=[*cat.offers, extra])
    rec = recommend(ctx("tyre-fitting"), cat, PLATFORM)
    assert rec is not None and rec.offer.id == "wheel-alignment"


def test_offers_below_the_threshold_are_not_made() -> None:
    cat = default_catalogue()
    weak = [
        Offer.model_validate(
            o.model_dump() | {"priority": 1, "triggers": [{"service": t.service, "weight": 0.1} for t in o.triggers]}
        )
        for o in cat.offers
    ]
    assert recommend(ctx("mot"), Catalogue(offers=weak), PLATFORM) is None


def test_disabled_offers_are_not_made() -> None:
    cat = default_catalogue()
    off = Catalogue(offers=[o.model_copy(update={"enabled": False}) for o in cat.offers])
    assert recommend(ctx("mot"), off, PLATFORM) is None


def test_a_platform_offer_the_platform_no_longer_sells_is_skipped() -> None:
    prices = {k: v for k, v in PLATFORM.items() if k != "interim-service"}
    assert recommend(ctx("mot"), default_catalogue(), prices) is None


def test_one_open_offer_at_a_time() -> None:
    assert recommend(ctx("tyre-fitting", open_offer="interim-service"), default_catalogue(), PLATFORM) is None


def test_scenario_e_no_workshop_service_means_no_offer() -> None:
    assert recommend(ctx(None), default_catalogue(), PLATFORM) is None


@pytest.mark.parametrize("base", ["diagnostic", "recall", "brake-inspection-unknown"])
def test_fault_recall_and_unknown_services_get_no_offer(base: str) -> None:
    assert recommend(ctx(base), default_catalogue(), PLATFORM) is None


def test_scenario_g_a_safety_concern_blocks_every_offer() -> None:
    for base in PLATFORM:
        assert recommend(ctx(base, safety_concern=True), default_catalogue(), PLATFORM) is None


@pytest.mark.parametrize(
    "text",
    [
        "My brakes are making a grinding noise.",
        "brakes squealing badly",
        "the engine warning light came on",
        "There's smoke coming from the bonnet",
        "I can smell burning",
        "my brakes failed on the motorway",
        "the steering is pulling to one side",
    ],
)
def test_code_safety_screen_catches_urgent_symptoms(text: str) -> None:
    assert safety_concern(text)


@pytest.mark.parametrize(
    "text",
    ["I'd like to book an MOT.", "How much is a brake inspection?", "What time do you close?", "book a service"],
)
def test_code_safety_screen_ignores_routine_requests(text: str) -> None:
    assert not safety_concern(text)


def test_scenario_f_transparent_breakdown_with_no_discount() -> None:
    text = price_breakdown([("MOT", 5499), ("Interim service", 18900)])
    assert text == (
        "MOT from £54.99 plus interim service from £189 makes about £243.99 in total. These are "
        "starting prices; the service team confirms the final price for your car. There's no "
        "combined discount."
    )


def test_breakdown_with_a_price_on_request_gives_no_total() -> None:
    text = price_breakdown([("Tyre fitting", None), ("Wheel alignment check", 3500)])
    assert "£35" in text
    assert "total" not in text
    assert "tyre fitting is priced on request" in text.lower()
    assert "discount" in text


def test_single_item_breakdown() -> None:
    assert price_breakdown([("MOT", 5499)]) == (
        "MOT is from £54.99. This is a starting price; the service team confirms the final price "
        "for your car."
    )


def test_more_info_is_code_written_and_keeps_the_choice_open() -> None:
    rec = recommend(ctx("mot"), default_catalogue(), PLATFORM)
    assert rec is not None
    text = render_more(rec.offer, rec.price_pence)
    assert "oil" in text.lower()
    assert "£189" in text
    assert text.endswith("Would you like me to add it to your booking request?")


# --- catalogue validation ---------------------------------------------------------------


def _offer(**kw: object) -> Offer:
    base: dict[str, object] = {
        "id": "x", "name": "X check", "phrase": "an X check", "description": "a quick check",
        "more_info": "We check X.", "price_pence": 1000,
        "triggers": [{"service": "mot", "weight": 1.0}], "priority": 3,
    }
    base.update(kw)
    return Offer.model_validate(base)


def test_default_catalogue_is_valid_and_has_the_planned_offers() -> None:
    ids = {o.id for o in default_catalogue().offers}
    assert {"interim-service", "wheel-alignment", "brake-fluid-check", "aircon-check"} <= ids


def test_negative_prices_are_rejected() -> None:
    with pytest.raises(ValidationError):
        _offer(price_pence=-1)


def test_an_offer_needs_exactly_one_price_source() -> None:
    with pytest.raises(ValidationError):
        _offer(price_pence=None)
    with pytest.raises(ValidationError):
        _offer(platform_service="mot", price_pence=100)


@pytest.mark.parametrize("wording", ["We could add {offer} for {price}.", "Add {customer_name}?", "{offer"])
def test_templates_accept_only_known_placeholders(wording: str) -> None:
    with pytest.raises(ValidationError):
        _offer(wording=wording)


@pytest.mark.parametrize(
    "wording",
    [
        "You must add {offer}.",
        "This is urgent: {offer}.",
        "{offer} is necessary.",
        "Don't miss {offer}!",
        "Hurry, {offer} is a limited time deal.",
    ],
)
def test_templates_cannot_pressure_customers(wording: str) -> None:
    with pytest.raises(ValidationError):
        _offer(wording=wording)


def test_offer_ids_are_unique_in_a_catalogue() -> None:
    with pytest.raises(ValidationError):
        Catalogue(offers=[_offer(), _offer()])


def test_triggers_must_be_weighted_between_zero_and_one() -> None:
    with pytest.raises(ValidationError):
        _offer(triggers=[{"service": "mot", "weight": 1.5}])
