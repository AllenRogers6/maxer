# GeoNames offline city geodata

Maxer first resolves locations from its bundled US ZIP and Minnesota city centroid files. For worldwide city coverage, the worker can optionally read the GeoNames `cities15000` tab-separated export locally.

1. Download the GeoNames cities15000 archive from https://download.geonames.org/export/dump/cities15000.zip
2. Extract `cities15000.txt` into this directory as `geonames-cities15000.txt`.
3. Restart the Maxer worker. Job locations are geocoded in bounded batches and stored in SQLite; the source file is not read for each job.

Alternatively set `MAXER_GEONAMES_CITIES_FILE` to an existing local `cities15000.txt` file. The loader accepts a file up to 100 MiB and indexes populated-place rows only. It does not make network geocoding requests.

The GeoNames geographical database is provided under the Creative Commons Attribution 4.0 License (CC BY 4.0). Retain attribution to GeoNames when redistributing the data or derived database:
https://www.geonames.org/
https://creativecommons.org/licenses/by/4.0/
