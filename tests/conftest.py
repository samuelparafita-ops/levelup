import os
import tempfile

# Keep every test's databases out of the repo's data/ folder and never start the backup thread.
os.environ.setdefault("LIFEQUEST_DATA_DIR", tempfile.mkdtemp(prefix="lifequest-test-"))
os.environ["LIFEQUEST_BACKUP_KEEP"] = "0"
