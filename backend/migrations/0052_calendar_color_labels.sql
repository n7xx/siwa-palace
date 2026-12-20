CREATE TABLE IF NOT EXISTS calendar_color_labels (
  color text PRIMARY KEY,
  label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
