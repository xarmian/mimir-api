import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import { supabase, upstreamErrorResponse } from '$lib/server/supabase';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

// Handle OPTIONS request for CORS preflight
export const OPTIONS: RequestHandler = async () => {
  return new Response(null, {
    headers: corsHeaders
  });
};

const invalidNextToken = () =>
  json({ error: 'next-token must be a whole number' }, { status: 400, headers: corsHeaders });

// Read the next-token input: undefined when not supplied, null when it is not a whole number
function parseNextToken(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') {
    if (value.trim() === '') return undefined;
    if (!/^\d+$/.test(value.trim())) return null;
  } else if (typeof value !== 'number') {
    return null;
  }
  const token = Number(value);
  return Number.isSafeInteger(token) && token >= 0 ? token : null;
}

// Convert a numeric string to a number. Other values are left for the database to refuse:
// NaN would be sent as null, which means no limit.
function toNumber(value: any): any {
  if (typeof value !== 'string' || value.trim() === '') return value;
  const number = Number(value);
  return Number.isFinite(number) ? number : value;
}

// Format the raw transfers data to the desired response format
function formatTransfersResponse(data: any[], offset: number, limit: number) {
  // Map the raw transfers to the desired format
  const transfers = data.map(transfer => ({
    transactionId: transfer.transactionid,
    contractId: parseInt(transfer.contractid),
    timestamp: transfer.timestamp,
    round: transfer.round,
    sender: transfer.from,
    receiver: transfer.to,
    amount: transfer.amount
  }));

  // The next-token is the offset of the next page
  // If we have exactly the number of items requested, there might be more
  // (an offset that did not parse is sent as null, which starts at 0)
  const nextToken = transfers.length === limit && transfers.length > 0 
    ? String((offset || 0) + transfers.length)
    : undefined;

  // Construct the response object
  const response: any = {
    transfers
  };

  // Only add next-token if it exists
  if (nextToken) {
    response['next-token'] = nextToken;
  }

  return response;
}

// Handle POST request for ARC200 transfers with JSON body
export const POST: RequestHandler = async ({ request }: { request: Request }) => {
  try {
    // Get parameters from request body
    const requestParams = await request.json();
    const nextToken = parseNextToken(requestParams['next-token']);
    if (nextToken === null) return invalidNextToken();
    const limit = toNumber(requestParams.limit || 100);
    const offset = nextToken ?? toNumber(requestParams.offset || 0);
    
    // Call the RPC function with parameters passed directly with correct case
    const { data, error } = await supabase.rpc('get_arc200_transfers', {
      p_round: requestParams.round || null,
      p_limit: limit,
      p_offset: offset,
      p_contractid: requestParams.contractId || null, // Note: lowercase 'id'
      p_user: requestParams.user || null,
      p_from: requestParams.from || null,
      p_to: requestParams.to || null,
      p_min_round: requestParams.min_round || null,
      p_max_round: requestParams.max_round || null,
      p_includes: requestParams.includes || null
    }).abortSignal(request.signal);

    if (error) {
      console.error('Supabase RPC error:', error);
      throw error;
    }

    // Format the response
    const formattedResponse = formatTransfersResponse(data, offset, limit);
    
    // Return the formatted data
    return json(formattedResponse, { headers: corsHeaders });
    
  } catch (error) {
    console.error('Error fetching ARC200 transfers:', error);
    const upstreamResponse = upstreamErrorResponse(error, corsHeaders);
    if (upstreamResponse) return upstreamResponse;
    return json({ error: 'Internal server error' }, { 
      status: 500,
      headers: corsHeaders
    });
  }
};

// Handle GET request for ARC200 transfers
export const GET: RequestHandler = async ({ url, request }) => {
  try {
    // Get query parameters
    const nextToken = parseNextToken(url.searchParams.get('next-token'));
    if (nextToken === null) return invalidNextToken();
    const round = url.searchParams.get('round');
    const limit = parseInt(url.searchParams.get('limit') || '100');
    const offset = nextToken ?? parseInt(url.searchParams.get('offset') || '0');
    const contractId = url.searchParams.get('contractId');
    const user = url.searchParams.get('user');
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    const minRound = url.searchParams.get('min_round');
    const maxRound = url.searchParams.get('max_round');
    const includes = url.searchParams.get('includes');

    // Call the RPC function with parameters directly with correct case
    const { data, error } = await supabase.rpc('get_arc200_transfers', {
      p_round: round ? parseInt(round) : null,
      p_limit: limit,
      p_offset: offset,
      p_contractid: contractId ? parseInt(contractId) : null, // Note: lowercase 'id'
      p_user: user || null,
      p_from: from || null,
      p_to: to || null,
      p_min_round: minRound ? parseInt(minRound) : null,
      p_max_round: maxRound ? parseInt(maxRound) : null,
      p_includes: includes || null
    }).abortSignal(request.signal);

    if (error) {
      console.error('Supabase RPC error:', error);
      throw error;
    }
    
    // Format the response
    const formattedResponse = formatTransfersResponse(data, offset, limit);
    
    // Return the formatted data
    return json(formattedResponse, { headers: corsHeaders });
    
  } catch (error) {
    console.error('Error fetching ARC200 transfers:', error);
    const upstreamResponse = upstreamErrorResponse(error, corsHeaders);
    if (upstreamResponse) return upstreamResponse;
    return json({ error: 'Internal server error' }, { 
      status: 500,
      headers: corsHeaders
    });
  }
};
