CREATE TABLE public.test_catalog (
    id integer PRIMARY KEY CHECK (id = 1),
    version bigint NOT NULL,
    active boolean NOT NULL,
    offerings_json text NOT NULL
);
