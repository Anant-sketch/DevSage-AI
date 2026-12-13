def apply_coupon(subtotal, coupon_code, coupons):
    if not coupon_code:
        return subtotal
    discount = coupons[coupon_code]
    return max(0.0, subtotal - discount)


def calculate_order_total(items, tax_rate, coupon_code=None, coupons=None):
    coupons = coupons or {}
    subtotal = sum(item["price"] * item["qty"] for item in items)
    discounted = apply_coupon(subtotal, coupon_code, coupons)
    return round(discounted * (1 + tax_rate), 2)


def split_evenly(total_cents, num_people):
    per_person = total_cents // num_people
    return [per_person for _ in range(num_people)]
