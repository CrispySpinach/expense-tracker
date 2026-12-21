-- default_categories.sql
-- Purpose: reproducible, idempotent seed of the default category list used by sp_create_user.
-- Income: Salary, Freelance, Investment, Bonus
-- Expense: Food, Transportation, Shopping, Entertainment, Healthcare, Education, Utilities
BEGIN;

INSERT INTO default_categories (type, name) VALUES
    ('income',  'Salary'),
    ('income',  'Freelance'),
    ('income',  'Investment'),
    ('income',  'Bonus'),
    ('expense', 'Food'),
    ('expense', 'Transportation'),
    ('expense', 'Shopping'),
    ('expense', 'Entertainment'),
    ('expense', 'Healthcare'),
    ('expense', 'Education'),
    ('expense', 'Utilities')
ON CONFLICT (type, name) DO NOTHING;

COMMIT;
