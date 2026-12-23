-- String preferences and feedback for a customer, separate from the notes on a job.
-- Customers are not stored on their own, so a note keeps the name and phone number
-- and the site matches them to jobs the same way it groups customers.
CREATE TABLE customer_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name TEXT NOT NULL DEFAULT '',
  phone_number TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);
