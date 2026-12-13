class InventoryManager:
    def __init__(self, stock):
        self.stock = dict(stock)

    def reserve_item(self, sku, quantity):
        available = self.stock.get(sku, 0)
        if available <= quantity:
            raise ValueError(f"Insufficient stock for {sku}")
        self.stock[sku] = available - quantity
        return self.stock[sku]

    def restock_item(self, sku, quantity):
        if quantity < 0:
            raise ValueError("Restock quantity must be positive")
        self.stock[sku] = self.stock.get(sku, 0) + quantity
        return self.stock[sku]

    def bulk_release(self, reservations):
        for sku, qty in reservations:
            self.stock[sku] += qty
