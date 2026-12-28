import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import { supabase, upstreamErrorResponse } from '$lib/server/supabase';
import {
  InvalidParamError,
  invalidParamResponse,
  requiredJsonBody,
  requireInRange
} from '$lib/server/params';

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

// Shared function to prepare parameters for the RPC call
function prepareRpcParams(params: Record<string, any>): { p_app_id: number; p_player_address: string } {
  const rpcParams: { p_app_id?: number; p_player_address?: string } = {};

  // Convert appId to number if present
  if (params.appId !== undefined && params.appId !== null) {
    rpcParams.p_app_id = parseInt(String(params.appId), 10);
    if (isNaN(rpcParams.p_app_id)) {
        throw new InvalidParamError('Invalid appId format. Must be a number.');
    }
    requireInRange('appId', rpcParams.p_app_id, 64);
  } else {
    throw new InvalidParamError('appId is required');
  }

  // Pass address as string if present
  if (params.address !== undefined && params.address !== null) {
    rpcParams.p_player_address = String(params.address);
  } else {
    throw new InvalidParamError('address is required');
  }

  return rpcParams as { p_app_id: number; p_player_address: string };
}

// Handle POST request for Hov player stats with JSON body
export const POST: RequestHandler = async ({ request }: { request: Request }) => {
  try {
    // Get parameters from request body
    const requestParams = await requiredJsonBody(request);

    // Prepare parameters for RPC call
    const rpcParams = prepareRpcParams(requestParams);

    // Call the RPC function with direct parameters
    const { data, error } = await supabase.rpc('get_player_stats', rpcParams).abortSignal(request.signal);
        
    if (error) {
      console.error('Supabase RPC error (POST /hov/players):', error);
      throw error; // Re-throw other Supabase errors
    }

    // Return the data directly as the function returns the desired JSON structure
    return json(data, { headers: corsHeaders });

  } catch (error) {
    const invalidParam = invalidParamResponse(error, corsHeaders);
    if (invalidParam) return invalidParam;
    console.error('Error fetching Hov player stats (POST):', error);
    const upstreamResponse = upstreamErrorResponse(error, corsHeaders);
    if (upstreamResponse) return upstreamResponse;
    // Generic internal server error for other cases
    return json({ error: 'Internal server error' }, {
      status: 500,
      headers: corsHeaders
    });
  }
};

// Handle GET request for Hov player stats
export const GET: RequestHandler = async ({ url, request }) => {
  try {
    // Get query parameters
    const queryParams = {
      appId: url.searchParams.get('appId'),
      address: url.searchParams.get('address'),
    };

    // Prepare parameters for RPC call
    const rpcParams = prepareRpcParams(queryParams);

    // Call the RPC function with direct parameters
    const { data, error } = await supabase.rpc('get_player_stats', rpcParams).abortSignal(request.signal);

    if (error) {
      console.error('Supabase RPC error (GET /hov/players):', error);
      throw error; // Re-throw other Supabase errors
    }

    // Return the data directly
    return json(data, { headers: corsHeaders });

  } catch (error) {
    const invalidParam = invalidParamResponse(error, corsHeaders);
    if (invalidParam) return invalidParam;
    console.error('Error fetching Hov player stats (GET):', error);
    const upstreamResponse = upstreamErrorResponse(error, corsHeaders);
    if (upstreamResponse) return upstreamResponse;
    // Generic internal server error
    return json({ error: 'Internal server error' }, {
      status: 500,
      headers: corsHeaders
    });
  }
}; 