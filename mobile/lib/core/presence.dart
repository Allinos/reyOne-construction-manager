import 'dart:convert';

import 'package:geolocator/geolocator.dart';
import 'package:image_picker/image_picker.dart';

/// Proof of presence for attendance: GPS position and a front-camera selfie.

class GpsFix {
  GpsFix(this.lat, this.lng, this.accuracy);
  final double lat;
  final double lng;
  final double accuracy;
  Map<String, dynamic> toJson() => {'lat': lat, 'lng': lng, 'accuracy': accuracy};
}

/// Current position, or throws a message the user can act on.
Future<GpsFix> currentFix() async {
  if (!await Geolocator.isLocationServiceEnabled()) {
    throw 'Location is turned off. Turn on GPS / Location and try again.';
  }
  var perm = await Geolocator.checkPermission();
  if (perm == LocationPermission.denied) perm = await Geolocator.requestPermission();
  if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
    throw 'Allow location access for reyOne Site in your phone settings.';
  }
  try {
    final p = await Geolocator.getCurrentPosition(
      locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 20)),
    );
    return GpsFix(p.latitude, p.longitude, p.accuracy);
  } catch (_) {
    // No fresh fix (indoors / weak signal): use the last known one when recent.
    final last = await Geolocator.getLastKnownPosition();
    if (last != null && DateTime.now().difference(last.timestamp).inMinutes < 10) {
      return GpsFix(last.latitude, last.longitude, last.accuracy);
    }
    throw 'Could not get your location. Step outside or wait a moment and try again.';
  }
}

/// Takes a selfie with the front camera; returns a small JPEG data URL, or null if cancelled.
Future<String?> takeSelfie() async {
  final f = await ImagePicker().pickImage(
    source: ImageSource.camera,
    preferredCameraDevice: CameraDevice.front,
    maxWidth: 720,
    imageQuality: 60,
  );
  if (f == null) return null;
  return 'data:image/jpeg;base64,${base64Encode(await f.readAsBytes())}';
}
