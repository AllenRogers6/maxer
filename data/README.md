# Offline geographic reference data

`zip-centroids.csv` contains 2025 U.S. Census ZIP Code Tabulation Area (ZCTA) internal points, distributed as the `zip,lat,lng` extract in [us-zip-centroids](https://github.com/drewthomas00/us-zip-centroids). The upstream project documents its CSV as a direct extract of the U.S. Census Bureau's [2025 national ZCTA Gazetteer](https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_zcta_national.zip). Census data is a U.S. Government work in the public domain.

`mn-city-centroids.csv` is a small subset of incorporated Minnesota places (Gazetteer LSAD `25`) and their internal points from the [2025 Minnesota Places Gazetteer](https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_gaz_place_27.txt). Census data is a U.S. Government work in the public domain.

These points represent geographic areas, not street addresses, buildings, or driving routes. ZIP codes without a Census ZCTA and cities not present in the local Minnesota subset are intentionally unresolved. Maxer does not geocode them over the network or guess coordinates. An unresolved location is treated as unknown and is not excluded by the radius filter.

The ZIP and city files are reference data only. Job locations and search preferences are resolved locally; no location is sent to a geocoding service.
