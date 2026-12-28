import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import { supabase, upstreamErrorResponse } from '$lib/server/supabase';
import { integer, invalidParamResponse, jsonBody } from '$lib/server/params';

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

// Handle POST request for ARC72 collections with JSON body
export const POST: RequestHandler = async ({ request }: { request: Request }) => {
  try {
    // Get parameters from request body
    const requestParams = await jsonBody(request);
    
    // Call the RPC function with a single JSON parameter
    const { data, error } = await supabase
      .rpc('get_arc72_collections', {
        params: requestParams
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
    console.error('Error fetching ARC72 collections:', error);
    const upstreamResponse = upstreamErrorResponse(error, corsHeaders);
    if (upstreamResponse) return upstreamResponse;
    return json({ error: 'Internal server error' }, { 
      status: 500,
      headers: corsHeaders
    });
  }
};

// Handle GET request for ARC72 collections
export const GET: RequestHandler = async ({ url, request }) => {
  try {
    // Get query parameters
    const contractId = url.searchParams.get('contractId');
    const verified = integer('verified', url.searchParams.get('verified'));
    const blacklisted = url.searchParams.get('blacklisted');
    const creator = url.searchParams.get('creator');
    const mintMinRound = url.searchParams.get('mint-min-round');
    const mintMaxRound = url.searchParams.get('mint-max-round');
    const includes = url.searchParams.get('includes');
    const limit = integer('limit', url.searchParams.get('limit'));
    const nextToken = url.searchParams.get('next-token');
    const name = url.searchParams.get('name');

    // Create parameters object for RPC call
    const queryParams: Record<string, any> = {};
    
    if (contractId) queryParams.contractId = contractId;
    if (verified !== undefined) queryParams.verified = verified;
    if (blacklisted) queryParams.blacklisted = blacklisted === 'true';
    if (creator) queryParams.creator = creator;
    if (mintMinRound) queryParams['mint-min-round'] = mintMinRound;
    if (mintMaxRound) queryParams['mint-max-round'] = mintMaxRound;
    if (includes) queryParams.includes = includes;
    if (limit !== undefined) queryParams.limit = limit;
    if (nextToken) queryParams['next-token'] = nextToken;
    if (name) queryParams.name = name;

    // Call the RPC function with the params parameter
    const { data, error } = await supabase
      .rpc('get_arc72_collections', {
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
    console.error('Error fetching ARC72 collections:', error);
    const upstreamResponse = upstreamErrorResponse(error, corsHeaders);
    if (upstreamResponse) return upstreamResponse;
    return json({ error: 'Internal server error' }, { 
      status: 500,
      headers: corsHeaders
    });
  }
};
