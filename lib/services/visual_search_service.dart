import '../models/product.dart';
import 'api_client.dart';

/// What the store found for a shopper's photo.
class VisualSearchResult {
  const VisualSearchResult({
    required this.products,
    this.label,
    this.category,
    this.colors = const [],
    this.isProduct = true,
  });

  /// Most similar first.
  final List<Product> products;

  /// What the item looks like, e.g. "Crossbody bag", when it was recognised.
  final String? label;
  final String? category;
  final List<String> colors;

  /// False when no product could be made out in the photo.
  final bool isProduct;

  factory VisualSearchResult.fromJson(Map<String, dynamic> json) {
    final analysis = json['analysis'];
    final details =
        analysis is Map<String, dynamic> ? analysis : const <String, dynamic>{};
    final label = (details['label'] as String?)?.trim();
    return VisualSearchResult(
      products: (json['products'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(Product.fromJson)
          .toList(),
      label: label == null || label.isEmpty ? null : label,
      category: details['category'] as String?,
      colors: (details['colors'] as List<dynamic>? ?? const [])
          .map((color) => color.toString())
          .toList(),
      isProduct: details['isProduct'] as bool? ?? true,
    );
  }
}

/// Search by photo. The photo is used for the search only and not stored.
class VisualSearchService {
  VisualSearchService(this._api);

  final ApiClient _api;

  Future<VisualSearchResult> search(List<int> bytes, String filename) async {
    final payload = await _api.postPublicImage('/visual-search', bytes, filename);
    return VisualSearchResult.fromJson(payload);
  }
}
