import { NextRequest, NextResponse } from 'next/server';
import { stripe } from '../../../lib/stripe';
import { supabase } from '../../../lib/supabaseClient';
import { sendEmail, generateInvoiceEmail } from '../../../lib/email';

export async function POST(request: NextRequest) {
  try {
    const { bookingId, paymentIntentId } = await request.json();

    if (!bookingId) {
      return NextResponse.json({ error: 'Booking ID is required' }, { status: 400 });
    }

    // Fetch booking
    const { data: booking, error: bookingError } = await supabase
      .from('bookings')
      .select(`
        *,
        users:tutor_id (vardas, pavarde)
      `)
      .eq('id', bookingId)
      .single();

    if (bookingError || !booking) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    }

    const targetPaymentIntentId = paymentIntentId || booking.payment_intent_id;
    if (!targetPaymentIntentId) {
      return NextResponse.json({ error: 'No payment_intent_id available to verify' }, { status: 400 });
    }

    // Retrieve PaymentIntent
    const pi = await stripe.paymentIntents.retrieve(targetPaymentIntentId);

    if (pi.status !== 'succeeded' || !pi.latest_charge) {
      return NextResponse.json(
        { error: `PaymentIntent not succeeded (status: ${pi.status})` },
        { status: 400 }
      );
    }

    // Update booking: mark as paid and persist payment_intent_id
    const { error: updateError } = await supabase
      .from('bookings')
      .update({ payment_status: 'paid', payment_intent_id: pi.id })
      .eq('id', bookingId);

    if (updateError) {
      return NextResponse.json({ error: 'Failed to update booking status' }, { status: 500 });
    }

    // Create payment record if not already recorded
    const { data: existingPayments } = await supabase
      .from('payments')
      .select('id')
      .eq('booking_id', bookingId)
      .eq('stripe_payment_id', pi.id)
      .limit(1);

    if (!existingPayments || existingPayments.length === 0) {
      await supabase
        .from('payments')
        .insert({
          booking_id: bookingId,
          stripe_payment_id: pi.id,
          amount: pi.amount / 100,
          currency: pi.currency,
          status: 'succeeded',
          payment_method: 'card',
        });
    }

    // Get slot details for invoice
    const { data: slots } = await supabase
      .from('availability')
      .select('start_time, end_time')
      .in('id', booking.slot_ids);

    const tutorName = booking.users ? `${booking.users.vardas} ${booking.users.pavarde}` : 'Unknown';
    const invoiceHtml = generateInvoiceEmail(
      booking.student_name,
      booking.id,
      parseFloat(booking.total_price.toString()),
      booking.lesson_slug,
      tutorName,
      slots || []
    );

    // Send invoice
    await sendEmail({
      to: booking.student_email,
      subject: `Mokėjimo sąskaita - ${booking.lesson_slug}`,
      html: invoiceHtml,
    });

    return NextResponse.json({ success: true, paymentIntentId: pi.id });
  } catch (error) {
    console.error('❌ Verify payment error:', error);
    return NextResponse.json({ error: 'Failed to verify payment' }, { status: 500 });
  }
} 