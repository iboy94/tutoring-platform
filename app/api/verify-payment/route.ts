import { NextRequest, NextResponse } from 'next/server';
import { getServerStripe } from '../../../lib/stripe';
import { supabase } from '../../../lib/supabaseClient';
import { sendEmail, generateInvoiceEmail } from '../../../lib/email';

export async function POST(request: NextRequest) {
  try {
    const { bookingId } = await request.json();

    if (!bookingId) {
      return NextResponse.json({ error: 'Booking ID is required' }, { status: 400 });
    }

    const stripe = getServerStripe();

    // Retrieve payment intent
    const { data: booking, error } = await supabase
      .from('bookings')
      .select('*')
      .eq('id', bookingId)
      .single();

    if (error || !booking || !booking.payment_intent_id) {
      return NextResponse.json({ error: 'Payment not found' }, { status: 404 });
    }

    const paymentIntent = await stripe.paymentIntents.retrieve(booking.payment_intent_id);

    return NextResponse.json({
      status: paymentIntent.status,
      paymentIntentId: paymentIntent.id,
    });
  } catch (error) {
    console.error('Error verifying payment:', error);
    return NextResponse.json({ error: 'Failed to verify payment' }, { status: 500 });
  }
} 