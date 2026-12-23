from __future__ import annotations

from datetime import datetime
import json
from typing import Annotated, Any, Literal

from fastapi import Depends, FastAPI, HTTPException, Request
from pydantic import BaseModel, Field
from workers import asgi


DEFAULT_REEL_SIZE = 20

# Tables are defined in backend/migrations.
INVENTORY_SELECT = """
    SELECT i.*, COALESCE((
      SELECT json_group_object(colour, usage_count)
      FROM (
        SELECT j.colour, COUNT(*) AS usage_count
        FROM jobs j
        WHERE j.string_name = i.string_name AND j.uses_inventory = 1
        GROUP BY j.colour
      )
    ), '{}') AS used_by_colour,
    (SELECT COALESCE(SUM(cost_cents), 0) FROM past_reels p WHERE p.inventory_id = i.id) AS past_cost_cents
    FROM inventory i
"""


async def get_database(request: Request) -> Any:
    return request.scope["env"].DB


# The Cloudflare D1 database, bound as DB in wrangler.toml.
Database = Annotated[Any, Depends(get_database)]


async def location_exists(db: Any, name: str) -> bool:
    return await db.prepare("SELECT 1 FROM locations WHERE name = ?").bind(name).first() is not None


def is_duplicate(error: Exception) -> bool:
    return "UNIQUE constraint failed" in str(error)


class StringingItem(BaseModel):
    racket_model: str = Field(min_length=1, max_length=120)
    string_name: str = Field(min_length=1, max_length=120)
    colour: str = Field(min_length=1, max_length=80)
    tension: str = Field(min_length=1, max_length=40)
    total: float = Field(ge=0)
    uses_inventory: bool = True


class JobCreate(BaseModel):
    customer_name: str | None = Field(default=None, max_length=120)
    phone_number: str | None = Field(default=None, max_length=40)
    items: list[StringingItem] = Field(min_length=1, max_length=20)
    pickup_date: str = Field(min_length=1, max_length=20)
    location: str
    notes: str = Field(default="", max_length=2000)


class JobUpdate(BaseModel):
    status: Literal["Open", "Complete"] | None = None
    notes: str | None = Field(default=None, max_length=2000)
    pickup_date: str | None = Field(default=None, min_length=1, max_length=20)
    location: str | None = None


class CustomerNoteCreate(BaseModel):
    customer_name: str = Field(default="", max_length=120)
    phone_number: str = Field(default="", max_length=40)
    note: str = Field(min_length=1, max_length=2000)


class InventoryString(BaseModel):
    brand: str = Field(min_length=1, max_length=50)
    model: str = Field(min_length=1, max_length=69)
    colours: list[str] = Field(min_length=1, max_length=30)


def clean_string(payload: InventoryString) -> tuple[str, str, str, list[str]]:
    """Return the brand, model, full name and colours, tidied."""
    brand = " ".join(payload.brand.split())
    model = " ".join(payload.model.split())
    if not brand or not model:
        raise HTTPException(status_code=422, detail="Add a brand and a model.")
    by_key = {colour.strip().casefold(): colour.strip() for colour in payload.colours if colour.strip()}
    if not by_key:
        raise HTTPException(status_code=422, detail="Add at least one colour.")
    return brand, model, f"{brand} {model}", sorted(by_key.values(), key=str.casefold)


def row_to_job(row: dict) -> dict:
    job = dict(row)
    job["total"] = job.pop("total_cents") / 100
    job["uses_inventory"] = bool(job["uses_inventory"])
    return job


def row_to_inventory(row: dict) -> dict:
    inventory = dict(row)
    inventory["colours"] = json.loads(inventory["colours"])
    usage = inventory.pop("used_by_colour", "{}")
    manual_usage = inventory.pop("manual_used_by_colour", "{}")
    inventory["used_by_colour"] = json.loads(usage) if isinstance(usage, str) else usage
    inventory["manual_used_by_colour"] = json.loads(manual_usage) if isinstance(manual_usage, str) else manual_usage
    reels = json.loads(inventory.pop("reels_by_colour"))
    inventory["size_by_colour"] = {}
    inventory["remaining_by_colour"] = {}
    inventory["cost_by_colour"] = {}
    for colour in inventory["colours"]:
        reel = reels.get(colour, {})
        size = int(reel.get("size", DEFAULT_REEL_SIZE))
        used = int(inventory["used_by_colour"].get(colour, 0)) + int(inventory["manual_used_by_colour"].get(colour, 0))
        inventory["size_by_colour"][colour] = size
        cost_cents = reel.get("cost_cents")
        inventory["cost_by_colour"][colour] = None if cost_cents is None else cost_cents / 100
        inventory["remaining_by_colour"][colour] = max(0, size - (used - int(reel.get("start", 0))))
    current_cents = sum(reel.get("cost_cents") or 0 for reel in reels.values())
    inventory["total_spent"] = (inventory.pop("past_cost_cents", 0) + current_cents) / 100
    return inventory


app = FastAPI(title="Stringing Desk API")


class LocationCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class LocationUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/jobs")
async def list_jobs(db: Database) -> list[dict]:
    result = await db.prepare("SELECT * FROM jobs ORDER BY CASE WHEN status = 'Complete' THEN 1 ELSE 0 END ASC, pickup_date ASC, id DESC").run()
    return [row_to_job(row) for row in result.results]


@app.get("/api/inventory")
async def list_inventory(db: Database) -> list[dict]:
    result = await db.prepare(f"{INVENTORY_SELECT} ORDER BY i.string_name COLLATE NOCASE ASC").run()
    return [row_to_inventory(row) for row in result.results]


async def get_inventory(db: Any, inventory_id: int) -> dict:
    row = await db.prepare(f"{INVENTORY_SELECT} WHERE i.id = ?").bind(inventory_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Inventory item not found.")
    return row_to_inventory(row)


@app.get("/api/customer-notes")
async def list_customer_notes(db: Database) -> list[dict]:
    result = await db.prepare("SELECT * FROM customer_notes ORDER BY id DESC").run()
    return [dict(row) for row in result.results]


@app.post("/api/customer-notes", status_code=201)
async def create_customer_note(payload: CustomerNoteCreate, db: Database) -> dict:
    customer_name = payload.customer_name.strip()
    phone_number = payload.phone_number.strip()
    note = payload.note.strip()
    if not customer_name and not phone_number:
        raise HTTPException(status_code=422, detail="Add a customer name or phone number.")
    if not note:
        raise HTTPException(status_code=422, detail="Write a note first.")
    row = await db.prepare(
        "INSERT INTO customer_notes (customer_name, phone_number, note, created_at) VALUES (?, ?, ?, ?) RETURNING *"
    ).bind(customer_name, phone_number, note, datetime.now().isoformat(timespec="seconds")).first()
    return dict(row)


@app.delete("/api/customer-notes/{note_id}", status_code=204)
async def delete_customer_note(note_id: int, db: Database) -> None:
    deleted = await db.prepare("DELETE FROM customer_notes WHERE id = ? RETURNING id").bind(note_id).first()
    if deleted is None:
        raise HTTPException(status_code=404, detail="Note not found.")


@app.get("/api/locations")
async def list_locations(db: Database) -> list[dict]:
    result = await db.prepare("SELECT id, name FROM locations ORDER BY name COLLATE NOCASE ASC").run()
    return [dict(row) for row in result.results]


@app.post("/api/locations", status_code=201)
async def create_location(payload: LocationCreate, db: Database) -> dict:
    name = payload.name.strip()
    try:
        row = await db.prepare("INSERT INTO locations (name) VALUES (?) RETURNING id, name").bind(name).first()
    except Exception as error:
        if is_duplicate(error):
            raise HTTPException(status_code=409, detail="That location already exists.")
        raise
    return dict(row)


@app.patch("/api/locations/{location_id}")
async def update_location(location_id: int, payload: LocationUpdate, db: Database) -> dict:
    name = payload.name.strip()
    try:
        # A batch is one transaction. Jobs go first, while the old name can still be looked up.
        _, updated = await db.batch([
            db.prepare("UPDATE jobs SET location = ? WHERE location = (SELECT name FROM locations WHERE id = ?)").bind(name, location_id),
            db.prepare("UPDATE locations SET name = ? WHERE id = ? RETURNING id, name").bind(name, location_id),
        ])
    except Exception as error:
        if is_duplicate(error):
            raise HTTPException(status_code=409, detail="That location already exists.")
        raise
    if not updated.results:
        raise HTTPException(status_code=404, detail="Location not found.")
    return dict(updated.results[0])


@app.delete("/api/locations/{location_id}", status_code=204)
async def delete_location(location_id: int, db: Database) -> None:
    deleted = await db.prepare(
        """
        DELETE FROM locations
        WHERE id = ? AND NOT EXISTS (SELECT 1 FROM jobs WHERE jobs.location = locations.name)
        RETURNING id
        """
    ).bind(location_id).first()
    if deleted is None:
        if await db.prepare("SELECT 1 FROM locations WHERE id = ?").bind(location_id).first() is None:
            raise HTTPException(status_code=404, detail="Location not found.")
        raise HTTPException(status_code=409, detail="This location is used by existing jobs and cannot be deleted.")


class InventoryColour(BaseModel):
    colour: str = Field(min_length=1, max_length=80)


class ReelSize(InventoryColour):
    size: int = Field(ge=1, le=500)


class ReelCost(InventoryColour):
    cost: float | None = Field(default=None, ge=0, le=10000)


def to_cents(cost: float | None) -> int:
    # -1 stands for "not known"; the SQL turns it into NULL, which json_patch removes.
    return -1 if cost is None else round(cost * 100)


# SQL for one colour (?1) of an inventory row: every use so far, and its current reel.
USED_COUNT = """(
  COALESCE((SELECT value FROM json_each(inventory.manual_used_by_colour) WHERE key = ?1), 0) + (
    SELECT COUNT(*) FROM jobs j
    WHERE j.string_name = inventory.string_name AND j.colour = ?1 AND j.uses_inventory = 1
  )
)"""
REEL_SIZE = f"COALESCE((SELECT json_extract(value, '$.size') FROM json_each(inventory.reels_by_colour) WHERE key = ?1), {DEFAULT_REEL_SIZE})"
REEL_COST = "(SELECT json_extract(value, '$.cost_cents') FROM json_each(inventory.reels_by_colour) WHERE key = ?1)"
REEL_START = "COALESCE((SELECT json_extract(value, '$.start') FROM json_each(inventory.reels_by_colour) WHERE key = ?1), 0)"


async def get_inventory_colour(db: Any, inventory_id: int, colour: str) -> None:
    item = await get_inventory(db, inventory_id)
    if colour not in item["colours"]:
        raise HTTPException(status_code=422, detail="That colour is not in this inventory item.")


@app.post("/api/inventory/{inventory_id}/consume")
async def consume_inventory(inventory_id: int, payload: InventoryColour, db: Database) -> dict:
    await get_inventory_colour(db, inventory_id, payload.colour)
    # The stock check and the increment are one statement, so simultaneous clicks cannot oversell a reel.
    manual_count = "COALESCE((SELECT value FROM json_each(inventory.manual_used_by_colour) WHERE key = ?1), 0)"
    updated = await db.prepare(
        f"""
        UPDATE inventory
        SET manual_used_by_colour = json_patch(manual_used_by_colour, json_object(?1, {manual_count} + 1))
        WHERE id = ?2 AND {USED_COUNT} - {REEL_START} < {REEL_SIZE}
        RETURNING id
        """
    ).bind(payload.colour, inventory_id).first()
    if updated is None:
        raise HTTPException(status_code=409, detail="No strings remain for that colour.")
    return await get_inventory(db, inventory_id)


@app.post("/api/inventory/{inventory_id}/restock")
async def restock_inventory(inventory_id: int, payload: ReelCost, db: Database) -> dict:
    """Open a new reel of the same size. Anything left on the old one is dropped."""
    await get_inventory_colour(db, inventory_id, payload.colour)
    # One transaction: the old reel is recorded before it is replaced.
    await db.batch([
        db.prepare(
            f"""
            INSERT INTO past_reels (inventory_id, colour, size, cost_cents, replaced_at)
            SELECT id, ?1, {REEL_SIZE}, {REEL_COST}, ?3 FROM inventory WHERE id = ?2
            """
        ).bind(payload.colour, inventory_id, datetime.now().isoformat(timespec="seconds")),
        db.prepare(
            f"""
            UPDATE inventory
            SET reels_by_colour = json_patch(reels_by_colour, json_object(?1, json_object(
              'size', {REEL_SIZE}, 'start', {USED_COUNT}, 'cost_cents', NULLIF(?3, -1))))
            WHERE id = ?2
            """
        ).bind(payload.colour, inventory_id, to_cents(payload.cost)),
    ])
    return await get_inventory(db, inventory_id)


@app.put("/api/inventory/{inventory_id}/reel-cost")
async def set_reel_cost(inventory_id: int, payload: ReelCost, db: Database) -> dict:
    """Record or clear what the current reel cost."""
    await get_inventory_colour(db, inventory_id, payload.colour)
    await db.prepare(
        "UPDATE inventory SET reels_by_colour = json_patch(reels_by_colour, json_object(?1, json_object('cost_cents', NULLIF(?2, -1)))) WHERE id = ?3"
    ).bind(payload.colour, to_cents(payload.cost), inventory_id).run()
    return await get_inventory(db, inventory_id)


@app.put("/api/inventory/{inventory_id}/reel-size")
async def set_reel_size(inventory_id: int, payload: ReelSize, db: Database) -> dict:
    """Change how many strings the current reel gives."""
    await get_inventory_colour(db, inventory_id, payload.colour)
    # json_patch merges, so the reel keeps its start.
    await db.prepare(
        "UPDATE inventory SET reels_by_colour = json_patch(reels_by_colour, json_object(?1, json_object('size', ?2))) WHERE id = ?3"
    ).bind(payload.colour, payload.size, inventory_id).run()
    return await get_inventory(db, inventory_id)


@app.get("/api/reel-costs")
async def list_reel_costs(db: Database) -> list[dict]:
    """Every reel, past and current, with its cost and the date it was opened."""
    inventory = (await db.prepare("SELECT id, string_name, colours, reels_by_colour FROM inventory").run()).results
    past = (await db.prepare("SELECT inventory_id, colour, cost_cents, replaced_at FROM past_reels ORDER BY id").run()).results
    first_jobs = (await db.prepare(
        "SELECT string_name, colour, MIN(created_at) AS first_used FROM jobs WHERE uses_inventory = 1 GROUP BY string_name, colour"
    ).run()).results
    names = {row["id"]: row["string_name"] for row in inventory}
    first_used = {(row["string_name"], row["colour"]): row["first_used"] for row in first_jobs}
    last_replaced: dict[tuple[int, str], str] = {}
    reels = []

    def add(inventory_id: int, colour: str, cost_cents: int | None) -> None:
        # A reel was opened when the one before it was replaced. The first has no recorded
        # date, so the first job that used it stands in.
        name = names.get(inventory_id)
        replaced = last_replaced.get((inventory_id, colour))
        reels.append({
            "string_name": name, "colour": colour,
            "cost": None if cost_cents is None else cost_cents / 100,
            "opened_at": replaced or first_used.get((name, colour)),
            "estimated": replaced is None,
        })

    for row in past:
        add(row["inventory_id"], row["colour"], row["cost_cents"])
        last_replaced[(row["inventory_id"], row["colour"])] = row["replaced_at"]
    for row in inventory:
        current = json.loads(row["reels_by_colour"])
        for colour in sorted({*json.loads(row["colours"]), *current}):
            add(row["id"], colour, current.get(colour, {}).get("cost_cents"))
    return reels


@app.post("/api/inventory", status_code=201)
async def create_inventory(payload: InventoryString, db: Database) -> dict:
    """Add a string. If that brand and model already exist, add the new colours to it."""
    brand, model, string_name, colours = clean_string(payload)
    existing = await db.prepare("SELECT id, colours FROM inventory WHERE string_name = ? COLLATE NOCASE").bind(string_name).first()
    if existing is not None:
        saved = json.loads(existing["colours"])
        known = {colour.casefold() for colour in saved}
        added = [colour for colour in colours if colour.casefold() not in known]
        if not added:
            raise HTTPException(status_code=409, detail="That string and colour are already in inventory.")
        await db.prepare(
            # Also fills in the brand on a string saved before brands were stored.
            """
            UPDATE inventory SET colours = ?1, model = CASE brand WHEN '' THEN ?3 ELSE model END, brand = CASE brand WHEN '' THEN ?2 ELSE brand END
            WHERE id = ?4
            """
        ).bind(json.dumps(sorted(saved + added, key=str.casefold)), brand, model, existing["id"]).run()
        return await get_inventory(db, existing["id"])
    try:
        row = await db.prepare("INSERT INTO inventory (string_name, brand, model, colours) VALUES (?, ?, ?, ?) RETURNING id").bind(string_name, brand, model, json.dumps(colours)).first()
    except Exception as error:
        if is_duplicate(error):
            raise HTTPException(status_code=409, detail="That string is already in inventory.")
        raise
    return await get_inventory(db, row["id"])


@app.delete("/api/inventory/{inventory_id}", status_code=204)
async def delete_inventory(inventory_id: int, db: Database) -> None:
    deleted = await db.prepare("DELETE FROM inventory WHERE id = ? RETURNING id").bind(inventory_id).first()
    if deleted is None:
        raise HTTPException(status_code=404, detail="Inventory item not found.")


@app.patch("/api/inventory/{inventory_id}")
async def update_inventory(inventory_id: int, payload: InventoryString, db: Database) -> dict:
    brand, model, string_name, colours = clean_string(payload)
    if await db.prepare("SELECT 1 FROM inventory WHERE string_name = ? COLLATE NOCASE AND id <> ?").bind(string_name, inventory_id).first() is not None:
        raise HTTPException(status_code=409, detail="That string is already in inventory.")
    try:
        # A batch is one transaction. Jobs go first, while the old name can still be looked up.
        await db.batch([
            db.prepare(
                "UPDATE jobs SET string_name = ? WHERE uses_inventory = 1 AND string_name = (SELECT string_name FROM inventory WHERE id = ?)"
            ).bind(string_name, inventory_id),
            db.prepare("UPDATE inventory SET string_name = ?, brand = ?, model = ?, colours = ? WHERE id = ?").bind(string_name, brand, model, json.dumps(colours), inventory_id),
        ])
    except Exception as error:
        if is_duplicate(error):
            raise HTTPException(status_code=409, detail="That string is already in inventory.")
        raise
    return await get_inventory(db, inventory_id)


@app.post("/api/jobs", status_code=201)
async def create_job(payload: JobCreate, db: Database) -> list[dict]:
    if not payload.customer_name and not payload.phone_number:
        raise HTTPException(status_code=422, detail="Add a customer name or phone number.")
    if not await location_exists(db, payload.location):
        raise HTTPException(status_code=422, detail="Choose a valid pickup location.")

    created_at = datetime.now().isoformat(timespec="seconds")  # UTC on Cloudflare
    customer_name = payload.customer_name.strip() or None if payload.customer_name else None
    phone_number = payload.phone_number.strip() or None if payload.phone_number else None
    insert = db.prepare(
        """
        INSERT INTO jobs
          (customer_name, phone_number, racket_model, string_name, colour, tension,
           pickup_date, location, total_cents, uses_inventory, status, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?)
        RETURNING *
        """
    )
    # A batch is one transaction: either every racket is saved or none are.
    results = await db.batch([
        insert.bind(customer_name, phone_number, item.racket_model.strip(), item.string_name.strip(),
                    item.colour.strip(), item.tension.strip(), payload.pickup_date, payload.location,
                    round(item.total * 100), int(item.uses_inventory), payload.notes.strip(), created_at)
        for item in payload.items
    ])
    return [row_to_job(row) for result in results for row in result.results]


@app.patch("/api/jobs/{job_id}")
async def update_job(job_id: int, payload: JobUpdate, db: Database) -> dict:
    updates = []
    values = []
    if payload.status is not None:
        updates.append("status = ?")
        values.append(payload.status)
    if payload.notes is not None:
        updates.append("notes = ?")
        values.append(payload.notes.strip())
    if payload.pickup_date is not None:
        updates.append("pickup_date = ?")
        values.append(payload.pickup_date)
    if payload.location is not None:
        if not await location_exists(db, payload.location):
            raise HTTPException(status_code=422, detail="Choose a valid pickup location.")
        updates.append("location = ?")
        values.append(payload.location)
    if not updates:
        raise HTTPException(status_code=400, detail="No changes supplied.")

    row = await db.prepare(f"UPDATE jobs SET {', '.join(updates)} WHERE id = ? RETURNING *").bind(*values, job_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    return row_to_job(row)


# Cloudflare starts the Worker from this name.
Default = asgi.entrypoint(app)
