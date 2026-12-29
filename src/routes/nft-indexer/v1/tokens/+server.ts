import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import { supabase, upstreamErrorResponse } from '$lib/server/supabase';
import {
  accountAddress,
  integer,
  invalidParamResponse,
  jsonBody,
  requireTokenCollection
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

// Handle POST request for ARC72 tokens with JSON body
export const POST: RequestHandler = async ({ request }: { request: Request }) => {
  try {
    // Get parameters from request body
    // Supports all parameters including:
    // - contractId: contract address
    // - tokenId: specific token ID
    // - owner: token owner address
    // - metadataText: string to search across all metadata fields
    // - metadataSearch: object with key-value pairs to match in metadata
    // Example: {"contractId": 398078, "metadataText": "Bored", "metadataSearch": {"properties.BACKGROUND": "Orange"}}
    let requestParams = await jsonBody(request);

    // The database fails on a list with a contractId_tokenId entry; it reads the same IDs as text.
    const tokenIds = requestParams?.tokenIds;
    if (
      Array.isArray(tokenIds) &&
      tokenIds.every((id) => typeof id === 'string' || typeof id === 'number') &&
      tokenIds.some((id) => String(id).includes('_'))
    ) {
      requestParams = { ...requestParams, tokenIds: tokenIds.join(',') };
    }
    requireTokenCollection(requestParams);

    const owner = accountAddress('owner', requestParams?.owner);
    if (owner !== undefined) requestParams = { ...requestParams, owner };

    // Call the RPC function with a single JSON parameter
    const { data, error } = await supabase
      .rpc('arc72_get_tokens', {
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

// Handle GET request for ARC72 tokens
export const GET: RequestHandler = async ({ url, request }) => {
  try {
    // Get query parameters
    const contractId = url.searchParams.get('contractId');
    const tokenId = url.searchParams.get('tokenId');
    const owner = url.searchParams.get('owner');
    const tokenIds = url.searchParams.get('tokenIds');
    const approved = url.searchParams.get('approved');
    const round = url.searchParams.get('round');
    const isBurned = url.searchParams.get('isBurned');
    const limit = integer('limit', url.searchParams.get('limit'));
    const nextToken = url.searchParams.get('next-token');
    const metadataSearch = url.searchParams.get('metadataSearch');
    const metadataText = url.searchParams.get('metadataText');
    const creator = url.searchParams.get('creator');

    // Create parameters object for RPC call
    const queryParams: Record<string, any> = {};

    if (contractId) queryParams.contractId = contractId;
    if (creator) queryParams.creator = creator;
    if (tokenId) queryParams.tokenId = tokenId;
    if (owner) queryParams.owner = accountAddress('owner', owner);
    if (tokenIds) queryParams.tokenIds = tokenIds;
    if (approved) queryParams.approved = approved;
    if (round) queryParams.round = round;
    if (isBurned) queryParams.isBurned = isBurned;
    if (limit !== undefined) queryParams.limit = limit;
    if (nextToken) queryParams['next-token'] = nextToken;
    if (metadataText) queryParams.metadataText = metadataText;
    
    // Handle structured metadata search
    if (metadataSearch) {
      let parsedMetadata: unknown;
      try {
        parsedMetadata = JSON.parse(metadataSearch);
      } catch {
        // Not valid JSON: refused below, like the other unsupported types
      }
      // An object matches by key; a string searches all metadata
      const isObject =
        typeof parsedMetadata === 'object' && parsedMetadata !== null && !Array.isArray(parsedMetadata);
      if (!isObject && typeof parsedMetadata !== 'string') {
        return json(
          { error: 'metadataSearch must be a JSON object or string' },
          { status: 400, headers: corsHeaders }
        );
      }
      queryParams.metadataSearch = parsedMetadata;
    }
    
    // Collect multiple key-value pairs from URL parameters
    const metadataParams: Record<string, string> = {};
    let hasMetadataParams = false;
    
    for (const [key, value] of url.searchParams.entries()) {
      if (key.startsWith('metadata.') && value) {
        const metadataKey = key.substring('metadata.'.length);
        metadataParams[metadataKey] = value;
        hasMetadataParams = true;
      }
    }
    
    // Only set metadataSearch from URL parameters if we have some
    // and the metadataSearch parameter wasn't explicitly provided
    if (hasMetadataParams && !metadataSearch) {
      queryParams.metadataSearch = metadataParams;
    }

    requireTokenCollection(queryParams);

    // Call the RPC function with the params parameter
    const { data, error } = await supabase
      .rpc('arc72_get_tokens', {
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
    console.error('Error fetching ARC72 tokens:', error);
    const upstreamResponse = upstreamErrorResponse(error, corsHeaders);
    if (upstreamResponse) return upstreamResponse;
    return json({ error: 'Internal server error' }, { 
      status: 500,
      headers: corsHeaders
    });
  }
}; 