// App Logic

// DOM Elements
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const previewImage = document.getElementById('preview-image');
const dropContent = document.querySelector('.drop-content');
const infoPanel = document.getElementById('info-panel');
const reportPanel = document.getElementById('report-panel');
const dateDisplay = document.getElementById('date-display');
const locationDisplay = document.getElementById('location-display');
const mapContainer = document.getElementById('map-container');
const mapPlaceholder = document.getElementById('map-placeholder');
const downloadBtn = document.getElementById('download-btn');

let map = null;
let marker = null;
let currentImageFile = null;

// Fix Leaflet Marker Icon
// Leaflet has trouble finding the default icon images when bundled or local
delete L.Icon.Default.prototype._getIconUrl;

L.Icon.Default.mergeOptions({
    iconRetinaUrl: 'marker-icon-2x.png',
    iconUrl: 'marker-icon.png',
    shadowUrl: 'marker-shadow.png',
});

// Initialize Map (but don't set view yet)
function initMap() {
    // We will initialize the map only when we have coordinates
}

// Event Listeners
dropZone.addEventListener('click', () => fileInput.click());

dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
});

dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('drag-over');
});

dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    const files = e.dataTransfer.files;
    if (files.length > 0) {
        handleFile(files[0]);
    }
});

fileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
        handleFile(e.target.files[0]);
    }
});

downloadBtn.addEventListener('click', downloadReport);

// Main File Handler
async function handleFile(file) {
    if (!file.type.startsWith('image/')) {
        alert('Por favor, sube una imagen válida.');
        return;
    }

    currentImageFile = file;

    // Show Preview
    const reader = new FileReader();
    reader.onload = (e) => {
        previewImage.src = e.target.result;
        previewImage.classList.remove('hidden');
        dropContent.style.opacity = '0';
    };
    reader.readAsDataURL(file);

    // Reset UI
    infoPanel.classList.add('hidden');
    reportPanel.classList.add('hidden');
    locationDisplay.textContent = 'Buscando...';
    dateDisplay.textContent = '--/--/----';

    // Process Metadata
    if (typeof ExifReader === 'undefined') {
        alert('Error: La librería ExifReader no se ha cargado correctamente.');
        return;
    }

    try {
        const tags = await ExifReader.load(file);
        console.log('Tags encontrados:', tags); // Debugging
        processMetadata(tags);
    } catch (error) {
        console.error('Error leyendo EXIF:', error);
        // Show the actual error to help debugging
        alert(`No se pudieron leer los metadatos: ${error.message || error}`);

        // Even if metadata fails, we can still "analyze" the image visually with AI
        locationDisplay.textContent = 'Metadatos no disponibles';
        reportPanel.classList.remove('hidden');
    }
}

function processMetadata(tags) {
    infoPanel.classList.remove('hidden');
    reportPanel.classList.remove('hidden');

    // 1. Date
    let dateStr = 'Fecha desconocida';
    if (tags['DateTimeOriginal']) {
        // Format: YYYY:MM:DD HH:MM:SS
        const rawDate = tags['DateTimeOriginal'].description;
        const parts = rawDate.split(' ')[0].split(':');
        if (parts.length === 3) {
            dateStr = `${parts[2]}/${parts[1]}/${parts[0]}`;
        }
    }
    dateDisplay.textContent = dateStr;

    // 2. GPS
    const lat = getExifLocation(tags, 'Latitude');
    const lon = getExifLocation(tags, 'Longitude');

    if (lat !== null && lon !== null) {
        locationDisplay.textContent = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
        updateMap(lat, lon);
        getTownName(lat, lon);
    } else {
        locationDisplay.textContent = 'Sin datos GPS válidos';
    }
}

// Helper to convert EXIF GPS to Decimal
function getExifLocation(tags, type) {
    // type is 'Latitude' or 'Longitude'
    const tagValue = tags[`GPS${type}`];
    const tagRef = tags[`GPS${type}Ref`];

    if (!tagValue || !tagRef) return null;

    // ExifReader returns value as array of arrays for rationals: [[deg,1], [min,1], [sec,1]]
    // or sometimes just numbers.
    const values = tagValue.value;

    if (!Array.isArray(values) || values.length < 3) return null;

    // Helper to get number from rational or number
    const getVal = (v) => {
        if (Array.isArray(v) && v.length === 2) return v[0] / v[1];
        return Number(v);
    };

    const degrees = getVal(values[0]);
    const minutes = getVal(values[1]);
    const seconds = getVal(values[2]);

    let dd = degrees + (minutes / 60) + (seconds / 3600);

    // Apply Reference (N, S, E, W)
    // tagRef.value is usually an array like ["N"] or string "N"
    let ref = tagRef.value;
    if (Array.isArray(ref)) ref = ref[0];

    if (ref === 'S' || ref === 'W') {
        dd = dd * -1;
    }

    return dd;
}

function updateMap(lat, lng) {
    mapPlaceholder.style.display = 'none';

    if (!map) {
        map = L.map('map', {
            preferCanvas: true // Helps with html2canvas
        }).setView([lat, lng], 15); // Zoom 15 for better satellite view

        // Satellite Layer (Esri World Imagery)
        L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
            attribution: 'Tiles &copy; Esri',
            crossOrigin: true
        }).addTo(map);

        // Labels Layer (Hybrid)
        L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
            attribution: '',
            crossOrigin: true
        }).addTo(map);
    } else {
        map.setView([lat, lng], 15);
    }

    if (marker) {
        map.removeLayer(marker);
    }

    marker = L.marker([lat, lng]).addTo(map)
        .bindPopup('Ubicación de la foto')
        .openPopup();

    // Force map resize in case container changed size
    setTimeout(() => {
        map.invalidateSize();
    }, 100);
}

async function getTownName(lat, lng) {
    try {
        const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`);
        const data = await response.json();

        const address = data.address;
        const town = address.town || address.city || address.village || address.hamlet || address.county || 'Ubicación desconocida';
        const country = address.country || '';

        locationDisplay.textContent = `${town}, ${country}`;
    } catch (error) {
        console.error('Error geocoding:', error);
        locationDisplay.textContent = 'Error obteniendo ubicación';
    }
}

// Generate Report (Print to PDF)
function downloadReport() {
    // Use native browser print - user can save as PDF
    // This bypasses all CORS/security issues with file:// protocol
    window.print();
}
