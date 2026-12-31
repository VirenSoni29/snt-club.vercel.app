
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import EventRegistration from "@/models/EventRegistration";
import Attendance from "@/models/Attendance";
import { getEventConfig } from "@/lib/eventRegistrations";
import {
  ATTENDANCE_RADIUS_METERS,
  getDistanceFromVenueInMeters,
} from "@/lib/geo";
export async function POST(req: Request) {
  try {
    const {
      event,
      email,
      rollNo,
      name,
      rating,
      feedback,
      lat,
      lng,
      deviceId,
    } = await req.json();

    // Verify required attendance details
    if (
      typeof event !== "string" ||
      !event.trim() ||
      typeof email !== "string" ||
      !email.trim() ||
      typeof rollNo !== "string" ||
      !rollNo.trim() ||
      typeof name !== "string" ||
      !name.trim()
    ) {
      return NextResponse.json(
        { error: "Invalid attendance details." },
        { status: 400 }
      );
    }

    const eventConfig = getEventConfig(event);

    if (!eventConfig) {
      return NextResponse.json(
        { error: "Invalid event." },
        { status: 400 }
      );
    }

    if (!eventConfig.attendanceOpen || !eventConfig.attendanceSessionId) {
      return NextResponse.json(
        {
          error: "Attendance submission is now closed for this event.",
        },
        { status: 403 }
      );
    }

    const sessionId = eventConfig.attendanceSessionId;

    // Verify device identification
    if (
      typeof deviceId !== "string" ||
      !deviceId.trim() ||
      deviceId.startsWith("dev_")
    ) {
      return NextResponse.json(
        { error: "Device verification required." },
        { status: 400 }
      );
    }

    // Validate browser geolocation coordinates
    if (
      typeof lat !== "number" ||
      typeof lng !== "number" ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return NextResponse.json(
        { error: "Valid location coordinates are required." },
        { status: 400 }
      );
    }

    // Verify geofence using the configured attendance radius
    const MAX_DISTANCE_METERS = ATTENDANCE_RADIUS_METERS;
    const distance = getDistanceFromVenueInMeters(lat, lng);

    if (!Number.isFinite(distance)) {
      return NextResponse.json(
        { error: "Unable to verify your location." },
        { status: 400 }
      );
    }

    if (distance > MAX_DISTANCE_METERS) {
      return NextResponse.json(
        {
          error: `You are ${distance.toFixed(0)}m away from the venue. You must be within ${MAX_DISTANCE_METERS}m to mark attendance.`,
        },
        { status: 403 }
      );
    }

    await connectDB();

    const normalizedEvent = event.toLowerCase();
    const normalizedEmail = email.trim().toLowerCase();

    // Verify registration exists
    const isRegistered = await EventRegistration.findOne({
      event: normalizedEvent,
      email: normalizedEmail,
    });

    if (!isRegistered) {
      return NextResponse.json(
        { error: "This email is not registered for the event." },
        { status: 400 }
      );
    }

    // Prevent duplicate submissions within the current session
    const existingSubmission = await Attendance.findOne({
      event: normalizedEvent,
      sessionId,
      $or: [
        { email: normalizedEmail },
        { deviceId },
      ],
    });

    if (existingSubmission) {
      if (existingSubmission.email === normalizedEmail) {
        return NextResponse.json(
          { error: "Attendance already marked for this email." },
          { status: 409 }
        );
      }

      return NextResponse.json(
        {
          error: "Attendance has already been recorded from this device.",
        },
        { status: 409 }
      );
    }

    // Record verified attendance
    await Attendance.create({
      event: normalizedEvent,
      sessionId,
      email: normalizedEmail,
      rollNo: rollNo.trim().toUpperCase(),
      name: name.trim(),
      deviceId,
      distanceFromVenue: distance,
      rating: Number(rating),
      feedback,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error.code === 11000) {
      return NextResponse.json(
        { error: "Duplicate submission detected." },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
