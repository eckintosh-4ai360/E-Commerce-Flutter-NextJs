import 'package:flutter_test/flutter_test.dart';
import 'package:globacart/services/visual_search_service.dart';

void main() {
  test('parses products in order with the recognised item', () {
    final result = VisualSearchResult.fromJson({
      'engine': 'hybrid',
      'analysis': {
        'isProduct': true,
        'label': 'Chronograph watch',
        'category': 'Watches',
        'colors': ['black', 'brown'],
      },
      'products': [
        {'id': 9, 'name': 'Luxury Watch', 'price': 120, 'images': ['https://example.com/w.jpg'], 'category': 'Watches', 'matchScore': 0.79},
        {'id': 2, 'name': 'Leather Tote', 'price': 50, 'images': [], 'category': 'Bags', 'matchScore': 0.38},
      ],
      'pendingIndex': 0,
    });

    expect(result.products.map((p) => p.id), [9, 2]);
    expect(result.label, 'Chronograph watch');
    expect(result.category, 'Watches');
    expect(result.colors, ['black', 'brown']);
    expect(result.isProduct, isTrue);
  });

  test('works when the photo was matched without recognition', () {
    final result = VisualSearchResult.fromJson({
      'engine': 'visual',
      'analysis': null,
      'products': [],
    });

    expect(result.products, isEmpty);
    expect(result.label, isNull);
    expect(result.colors, isEmpty);
    expect(result.isProduct, isTrue);
  });
}
