/* eslint-disable */
// Popup built as DOM nodes: tour data is never parsed as HTML
const popupContent = loc => {
  const p = document.createElement('p');
  // Stops made in the admin form may have no day or no description
  p.textContent = [loc.day ? `Day ${loc.day}` : '', loc.description || '']
    .filter(Boolean)
    .join(': ');
  return p;
};

export const displayMap = locations => {
  let map = L.map('map', { zoomControl: false });

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);

  const points = [];
  locations.forEach(loc => {
    points.push([loc.coordinates[1], loc.coordinates[0]]);
    L.marker([loc.coordinates[1], loc.coordinates[0]])
      .addTo(map)
      .bindPopup(popupContent(loc), {
        autoClose: false
      })
      .openPopup();
  });

  const bounds = L.latLngBounds(points).pad(0.5);
  map.fitBounds(bounds);

  map.scrollWheelZoom.disable();
};
