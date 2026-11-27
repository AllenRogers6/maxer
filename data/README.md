# Offline geographic reference data

This directory contains small, read-only reference datasets used by Maxer's local location resolver. The resolver uses these coordinates to estimate the center of a ZIP Code Tabulation Area (ZCTA) or a supported city; it does not geocode addresses or calculate driving routes.

## Bundled datasets

### ZIP Code Tabulation Areas

`zip-centroids.csv` contains the 2025 U.S. Census ZCTA internal points. Its header is `zip,lat,lng`, with five-digit ZCTA codes and decimal latitude/longitude values.

The file is distributed as the `zip,lat,lng` extract in [us-zip-centroids](https://github.com/drewthomas00/us-zip-centroids). That project documents the file as a direct extract of the U.S. Census Bureau's [2025 national ZCTA Gazetteer](https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_zcta_national.zip). Census source data is a U.S. Government work in the public domain.

A ZCTA is a statistical representation of a ZIP Code area, not a postal delivery boundary, street address, building, or exact service location.

### Minnesota places

`mn-city-centroids.csv` is a small subset of incorporated Minnesota places (Gazetteer LSAD `25`) and their internal points from the [2025 Minnesota Places Gazetteer](https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_gaz_place_27.txt). Its header is `city,state,lat,lng`; rows in this subset use the state code `MN`. Census source data is a U.S. Government work in the public domain.

## Resolution behavior and limits

- Coordinates represent geographic-area internal points. They are approximations for location filtering, not street-level geocoding or route calculations.
- ZIP codes without a Census ZCTA and cities not present in the bundled Minnesota subset remain unresolved unless the optional GeoNames lookup can resolve the city.
- Maxer does not guess coordinates or send job locations or search preferences to a geocoding service.
- An unresolved location remains unknown; it is not silently treated as outside a user-selected radius.
- The CSV files are application reference data, not a place to store user addresses, job records, or other workspace data.

For optional city coverage beyond the bundled U.S. ZIP and Minnesota datasets, see [GeoNames offline city data](GEONAMES.md).

## Updating the datasets

When replacing a bundled file, keep its documented header and column order, preserve source attribution, validate every coordinate, and update the source year and provenance in this guide in the same change. Add or update tests in `src/lib/server/geo.test.ts` for any changed lookup behavior. Do not commit user-derived geocoding results or the optional GeoNames download.
