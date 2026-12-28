import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import { supabase, upstreamErrorResponse } from '$lib/server/supabase';
import { decimal, integer, invalidParamResponse, jsonBody, marketplacePostParams, wholeNumber } from '$lib/server/params';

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

// Handle POST request for marketplace listings with JSON body
export const POST: RequestHandler = async ({ request }: { request: Request }) => {
  try {
    // Get parameters from request body
    const requestParams = await jsonBody(request);
    
    // Call the RPC function with a single JSON parameter
    const { data, error } = await supabase
      .rpc('mp_get_listings', {
        params: marketplacePostParams(requestParams)
      }).abortSignal(request.signal);

    if (error) {
      console.error('Supabase RPC error:', error);
      throw error;
    }

    // Return the data directly
    return json(data, { headers: corsHeaders });
    
  } catch (error) {
    const invalidParam = invalidParamResponse(error, corsHeaders);
    if (invalidParam) return invalidParam;
    console.error('Error fetching marketplace listings:', error);
    const upstreamResponse = upstreamErrorResponse(error, corsHeaders);
    if (upstreamResponse) return upstreamResponse;
    return json({ error: 'Internal server error' }, { 
      status: 500,
      headers: corsHeaders
    });
  }
};

// Handle GET request for marketplace listings
export const GET: RequestHandler = async ({ url, request }) => {
  try {
    // Get query parameters
    const mpContractId = wholeNumber('mpContractId', url.searchParams.get('mpContractId'));
    const mpListingId = url.searchParams.get('mpListingId');
    const collectionId = url.searchParams.get('collectionId');
    const tokenId = url.searchParams.get('tokenId');
    const seller = url.searchParams.get('seller');
    const minRound = integer('min-round', url.searchParams.get('min-round'));
    const maxRound = integer('max-round', url.searchParams.get('max-round'));
    const minPrice = decimal('min-price', url.searchParams.get('min-price'));
    const maxPrice = decimal('max-price', url.searchParams.get('max-price'));
    const minTime = integer('min-time', url.searchParams.get('min-time'));
    const maxTime = integer('max-time', url.searchParams.get('max-time'));
    const currency = url.searchParams.get('currency');
    const active = url.searchParams.get('active');
    const sold = url.searchParams.get('sold');
    const deleted = url.searchParams.get('deleted');
    const next = url.searchParams.get('next-token');
    const limit = integer('limit', url.searchParams.get('limit'));

    // Create parameters object for RPC call
    const queryParams: Record<string, any> = {};
    
    if (mpContractId !== undefined) queryParams.mpContractId = mpContractId;
    if (mpListingId) queryParams.mpListingId = mpListingId;
    if (collectionId) queryParams.collectionId = collectionId;
    if (tokenId) queryParams.tokenId = tokenId;
    if (seller) queryParams.seller = seller;
    if (minRound !== undefined) queryParams['min-round'] = minRound;
    if (maxRound !== undefined) queryParams['max-round'] = maxRound;
    if (minPrice !== undefined) queryParams['min-price'] = minPrice;
    if (maxPrice !== undefined) queryParams['max-price'] = maxPrice;
    if (minTime !== undefined) queryParams['min-time'] = minTime;
    if (maxTime !== undefined) queryParams['max-time'] = maxTime;
    if (currency) queryParams.currency = currency;
    if (active) queryParams.active = active === 'true';
    if (sold) queryParams.sold = sold === 'true';
    if (deleted) queryParams.deleted = deleted === 'true';
    if (next) queryParams.next = next;
    if (limit !== undefined) queryParams.limit = limit;

    // Call the RPC function with the params parameter
    const { data, error } = await supabase
      .rpc('mp_get_listings', {
        params: queryParams
      }).abortSignal(request.signal);

    if (error) {
      console.error('Supabase RPC error:', error);
      throw error;
    }

    // Return the data directly
    return json(data, { headers: corsHeaders });
    
  } catch (error) {
    const invalidParam = invalidParamResponse(error, corsHeaders);
    if (invalidParam) return invalidParam;
    console.error('Error fetching marketplace listings:', error);
    const upstreamResponse = upstreamErrorResponse(error, corsHeaders);
    if (upstreamResponse) return upstreamResponse;
    return json({ error: 'Internal server error' }, { 
      status: 500,
      headers: corsHeaders
    });
  }
};
