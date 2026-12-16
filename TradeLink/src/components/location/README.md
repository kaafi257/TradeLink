# LocationPicker

Auto-detect (GPS → nearest city) plus manual pick (country tabs, region groups, search with alternate spellings, "My town isn't listed").
Covers Ethiopia, Djibouti and Somalia (~218 cities in `cities.json`). Not wired into any page yet:

```tsx
import LocationPicker from "./components/location/LocationPicker";
<LocationPicker onChange={(loc) => console.log(loc)} />
```
To add every town, replace `cities.json` with a GeoNames export in the same shape `{countries, cities:[{n,c,r,lat,lon,p,a}]}`.
Icon options (SVG, 1024x1024) are in `public/brand/icon-options/`.
