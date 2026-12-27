import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import MapView, { Marker, Polygon, Polyline } from 'react-native-maps'
import { previewRegion, type PreviewGeometry } from '../../shared/lib/geometry-preview'

export function GeometryPreviewMap({ geometry, label, onMapPress }: { geometry: PreviewGeometry | null; label: string; onMapPress?: (coordinate: { latitude: number; longitude: number }) => void }) {
  let region = { latitude: 46.6, longitude: 2.2, latitudeDelta: 5.2, longitudeDelta: 6.4 }
  try { if (geometry) region = previewRegion(geometry) } catch {
    return <Text accessibilityRole="alert" style={styles.helper}>Aperçu cartographique indisponible pour cette géométrie.</Text>
  }
  return <View style={styles.root}>
    <Text style={styles.label}>{label}</Text>
    <MapView accessibilityLabel={label} style={styles.map} initialRegion={region} showsUserLocation={false} showsMyLocationButton={false} onPress={onMapPress ? (event) => onMapPress(event.nativeEvent.coordinate) : undefined}>
      {geometry?.kind === 'point' ? <Marker coordinate={geometry.point} title={label} /> : null}
      {geometry?.kind === 'line' ? geometry.lines.map((line, index) => <Polyline key={index} coordinates={line} strokeColor="#34d399" strokeWidth={4} />) : null}
      {geometry?.kind === 'polygon' ? <Polygon coordinates={geometry.rings[0]} holes={geometry.rings.slice(1)} strokeColor="#34d399" fillColor="#34d39933" strokeWidth={2} /> : null}
    </MapView>
  </View>
}

const styles = StyleSheet.create({
  root: { gap: 8, alignSelf: 'stretch' },
  label: { color: '#f8fafc', fontSize: 14, fontWeight: '800' },
  helper: { color: '#cbd5e1', fontSize: 13, lineHeight: 19 },
  map: { height: 250, borderRadius: 12 },
})
