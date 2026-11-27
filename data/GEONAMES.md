# Optional GeoNames city data

Maxer includes a U.S. ZIP Code Tabulation Area centroid dataset and a small Minnesota city-centroid subset. An optional local GeoNames file can supplement those bundled lookups for city names with a country or region suffix recognized by Maxer's resolver.

This is an offline lookup source, not a network geocoding service. It does not provide street-address resolution, exact building coordinates, or driving routes. It also does not guarantee that every country or location string can be resolved.

## Install the dataset

1. Download the GeoNames `cities15000.zip` archive from [GeoNames](https://download.geonames.org/export/dump/cities15000.zip).
2. Extract `cities15000.txt` into this directory as `geonames-cities15000.txt`.
3. Restart the Maxer processes that use location resolution so they rebuild their in-memory lookup.

The default lookup path is:

```text
data/geonames-cities15000.txt
```

Alternatively, set `MAXER_GEONAMES_CITIES_FILE` to the absolute path of an existing GeoNames `cities15000.txt` file in the environment of the server/worker process. Use the same path for every process that needs consistent location resolution.

The loader accepts regular input only within its configured size bounds (at least 1 KiB and no more than 100 MiB). It reads populated-place records (GeoNames feature class `P`), normalizes city names, and indexes by city, country, and available first-level administrative region. The parsed lookup is cached in process memory; the text file is not read for every job. Invalid or undersized data is ignored and recorded as a diagnostic rather than used to produce guessed coordinates.

The optional file is listed in the repository's `.gitignore`. Do not commit the downloaded archive, extracted dataset, or derived user/workspace location data.

## Attribution and license

GeoNames geographical data is provided under the [Creative Commons Attribution 4.0 International License (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/). Retain attribution to [GeoNames](https://www.geonames.org/) when redistributing the dataset or derived data.
