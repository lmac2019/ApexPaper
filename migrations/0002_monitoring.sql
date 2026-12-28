-- Grant access from the D1 console or the owner command, never from signup.
CREATE TABLE monitors (
 owner TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE
) STRICT;
CREATE INDEX trades_date ON trades(created);

-- The dashboard uses only the most recent 30 UTC dates.
CREATE TRIGGER expire_visits AFTER INSERT ON visits
BEGIN
 DELETE FROM visits WHERE day < date('now','-29 days');
 DELETE FROM activity WHERE day < date('now','-29 days');
END;
