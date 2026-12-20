import pytest

from app import costs

CFG = {"costs": {"default_price_per_kg": 20,
                 "materials": {"PLA": 25, "PETG": 30, "PETG-CF": 40, "SNAPSPEED PLA": 18}}}


@pytest.mark.parametrize("material, price", [
    ("PLA", 25), ("pla", 25), ("PLA Basic", 25), ("PLA Silk", 25),
    ("PETG", 30), ("PETG HF", 30), ("PETG-CF", 40), ("PETG CF", 40), ("petg_cf", 40),
    ("Snapspeed PLA", 18), ("NYLON", 20), ("", 20),
])
def test_price_per_kg(material, price):
    assert costs.price_per_kg(CFG, material) == price


def test_job_cost_per_material():
    cost, scaled = costs.job_cost(CFG, [{"type": "PLA", "g": 100}, {"type": "PETG", "g": 50}], 150)
    assert cost == pytest.approx(2.5 + 1.5)
    assert scaled == [{"type": "PLA", "g": 100.0}, {"type": "PETG", "g": 50.0}]


def test_job_cost_share_for_cancelled_print():
    cost, scaled = costs.job_cost(CFG, [{"type": "PLA", "g": 100}], 100, share=0.5)
    assert cost == pytest.approx(1.25)
    assert scaled[0]["g"] == 50


def test_job_cost_without_split_uses_default_price():
    cost, scaled = costs.job_cost(CFG, [], 200)
    assert cost == pytest.approx(4.0) and scaled == []


def test_job_cost_prices_the_loaded_spool():
    # the print file only knows "PLA", the spool in the printer is "SNAPSPEED PLA"
    cost, _ = costs.job_cost(CFG, [{"type": "PLA", "g": 1000}], 1000, spools={"PLA": "SNAPSPEED PLA"})
    assert cost == 18


def test_add_materials_keeps_current_price():
    cfg = {"costs": {"default_price_per_kg": 20, "materials": {"PLA": 25}}}
    added = costs.add_materials(cfg, ["PLA Matte", "pla", "PEBA"])
    assert added == [{"name": "PLA MATTE", "price": 25}, {"name": "PEBA", "price": 20}]


def test_grams_from_length():
    # 1 m of 1.75 mm PLA is about 2.98 g
    assert costs.grams_from_length(1000, "PLA") == pytest.approx(2.98, abs=0.01)
    assert costs.density("PETG-CF") == costs.DENSITY["PETG"]
