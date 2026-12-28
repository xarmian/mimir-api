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

// Handle POST request for ARC200 tokens with JSON body
export const POST: RequestHandler = async ({ request }: { request: Request }) => {
  try {
    // Get parameters from request body
    const requestParams = await jsonBody(request);
    
    // Call the RPC function with a single JSON parameter
    const { data, error } = await supabase
      .rpc('get_arc200_tokens', {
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
    console.error('Error fetching ARC200 tokens:', error);
    const upstreamResponse = upstreamErrorResponse(error, corsHeaders);
    if (upstreamResponse) return upstreamResponse;
    return json({ error: 'Internal server error' }, { 
      status: 500,
      headers: corsHeaders
    });
  }
};

// Handle GET request for ARC200 tokens
export const GET: RequestHandler = async ({ url, request }) => {
  try {
    // Get query parameters
    const contractId = url.searchParams.get('contractId');
    const symbol = url.searchParams.get('symbol');
    const verified = integer('verified', url.searchParams.get('verified'));
    const limit = integer('limit', url.searchParams.get('limit'));
    const nextToken = url.searchParams.get('next-token');

    // Create parameters object for RPC call
    const queryParams: Record<string, any> = {};
    
    if (contractId) queryParams.contractId = contractId;
    if (symbol) queryParams.symbol = symbol;
    if (verified !== undefined) queryParams.verified = verified;
    if (limit !== undefined) queryParams.limit = limit;
    if (nextToken) queryParams['next-token'] = nextToken;

    // Call the RPC function with the params parameter
    const { data, error } = await supabase
      .rpc('get_arc200_tokens', {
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
    console.error('Error fetching ARC200 tokens:', error);
    const upstreamResponse = upstreamErrorResponse(error, corsHeaders);
    if (upstreamResponse) return upstreamResponse;
    return json({ error: 'Internal server error' }, { 
      status: 500,
      headers: corsHeaders
    });
  }
}; 